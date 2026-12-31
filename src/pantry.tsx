import { useEffect, useRef, useState } from "react";
import {
  Search,
  Plus,
  Trash2,
  ImagePlus,
  Check,
  Info,
  Box,
  Filter,
  History,
  SlidersHorizontal,
  Refrigerator,
  Layers3,
  Clock3,
  AlertTriangle,
} from "lucide-react";
import type { PageProps } from "./main";
import { today, plusDays, dayLabel, number, imageFor, type Row, type Api } from "./api";
import {
  Empty,
  Field,
  Loading,
  ErrorBox,
  Modal,
  SectionTitle,
  Result,
  useAction,
  useResource,
  Expiry,
  Qty,
} from "./ui";
import { prepareFoodImage, type FoodImage } from "./food-image";
export type Catalog = {
  foods: (Row & { id: string; name: string })[];
  units: (Row & { id: string; symbol: string; dimension: string })[];
  categories: Row[];
  locations: Row[];
};
export type Line = {
  food_id: string;
  quantity_input: string;
  input_unit_id: string;
  location_id: string;
  acquired_on: string;
  is_estimated: boolean;
  actual_expiry_on: string;
  reference_use_by_on: string;
  reference_note: string;
  reference_guideline_id: string;
  total_price: string;
  shopping_item_id?: string;
  raw_name?: string;
};
const normalizeName = (value: string) =>
  value.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[đĐ]/g, "d").toLowerCase().trim();
const matchingLocation = (c: Catalog, f?: Row) => {
  const category = f?.category ?? c.categories.find(x => x.id === f?.category_id)?.name;
  const kinds = category === "Thực phẩm đông lạnh" ? "frozen" :
    ["Rau củ","Trái cây","Thịt và cá","Trứng và sữa"].includes(category ?? "") ? "refrigerated" : "pantry";
  return c.locations.find(l => l.storage_type === kinds)?.id ?? c.locations[0]?.id ?? "";
};
const displayQuantity = (value: unknown, unit: string) => {
  const qty=Number(value);
  return qty >= 1000 && unit === "g" ? {qty:qty/1000,unit:"kg"} :
    qty >= 1000 && unit === "ml" ? {qty:qty/1000,unit:"l"} : {qty,unit};
};
// Server publishes the active space's local day with each lot, rather than
// comparing a device clock against a different household timezone.
export const actualExpired = (l:Row) => !!l.expiry_date && l.expiry_date < (l.local_today ?? today());
export const pastReference = (l:Row) => !l.expiry_date && !!l.reference_date && l.reference_date < (l.local_today ?? today());
const unitFactor = (c:Catalog,input:string,base:string) =>
  Number(c.units.find(u=>u.symbol===input)?.factor_to_base ?? 1) /
  Number(c.units.find(u=>u.symbol===base)?.factor_to_base ?? 1);
const roundBase = (qty:number) => Math.round(qty*1e6)/1e6;
const baseQuantityText = (qty:number) => qty.toLocaleString("vi-VN",{maximumFractionDigits:6});

export const blankLine = (c: Catalog, food?: Row): Line => ({
  food_id: food?.id ?? "",
  quantity_input: "",
  input_unit_id: food?.base_unit_id ?? "",
  location_id: matchingLocation(c,food),
  acquired_on: today(),
  is_estimated: false,
  actual_expiry_on: "",
  reference_use_by_on: "",
  reference_note: "",
  reference_guideline_id: "",
  total_price: "",
});
export const serializeLine = (l: Line) => ({
  ...l,
  quantity_input: Number(l.quantity_input),
  actual_expiry_on: l.actual_expiry_on || null,
  reference_use_by_on: l.reference_use_by_on || null,
  reference_note: l.reference_use_by_on ? l.reference_note || null : null,
  reference_guideline_id: l.reference_use_by_on
    ? l.reference_guideline_id || null
    : null,
  total_price: l.total_price === "" ? null : Number(l.total_price),
});
export function LineEditor({
  line,
  lIndex,
  catalog,
  api,
  path,
  onChange,
  onRemove,
  showFood = true,
  shoppingItems,
  compact = false,
  onCreateFood,
  disabled = false,
}: {
  line: Line;
  lIndex: number;
  catalog: Catalog;
  api: Api;
  path: string;
  onChange: (line: Line) => void;
  onRemove?: () => void;
  showFood?: boolean;
  shoppingItems?: Row[];
  compact?: boolean;
  onCreateFood?: (name: string) => void;
  disabled?: boolean;
}) {
  const [guides, setGuides] = useState<Row[]>([]),
    [guidesLoaded, setGuidesLoaded] = useState(false),
    [foodSearch, setFoodSearch] = useState("");
  const food = catalog.foods.find((f) => f.id === line.food_id);
  const location = catalog.locations.find((l) => l.id === line.location_id);
  const patch = (b: Partial<Line>) => onChange({ ...line, ...b });
  useEffect(() => {
    setGuides([]);
    setGuidesLoaded(false);
    let active=true;
    if (line.food_id)
      api(path + "/guidelines/" + line.food_id)
        .then(value=>{if(active)setGuides(value);})
        .catch(() => {})
        .finally(() => {if(active)setGuidesLoaded(true);});
    return ()=>{active=false;};
  }, [line.food_id, path, api]);
  const applicable = guides.filter(
    (g) => g.storage_type === location?.storage_type,
  );
  return (
    <section className="line-editor">
      <div className="row between">
        <strong>Thực phẩm {lIndex + 1}</strong>
        {onRemove && (
          <button
            type="button"
            className="icon-btn danger-text"
            onClick={onRemove}
            aria-label={`Xóa dòng ${lIndex + 1}`}
          >
            <Trash2 size={18} />
          </button>
        )}
      </div>
      {showFood ? (
        <div className="stack small-stack">
          {compact && <Field label="Tìm tên thực phẩm">
            <input value={foodSearch} placeholder="Gõ tên, ví dụ: cà rốt" aria-label={`Tìm thực phẩm dòng ${lIndex+1}`} onChange={e=>setFoodSearch(e.target.value)} disabled={disabled}
              onKeyDown={e=>{if(e.key==="Enter"){
                e.preventDefault();
                const found=catalog.foods.filter(f=>normalizeName(f.name).includes(normalizeName(foodSearch)));
                if(foodSearch.trim()&&found.length===1){
                  const f=found[0];
                  patch({food_id:f.id,shopping_item_id:undefined,input_unit_id:f.base_unit_id,location_id:matchingLocation(catalog,f),reference_guideline_id:"",reference_use_by_on:"",reference_note:""});
                }
              }}}/>
          </Field>}
        <Field label="Tên thực phẩm">
          <select
            value={line.food_id}
            required
            onChange={(e) => {
              const f = catalog.foods.find((f) => f.id === e.target.value);
              patch({
                food_id: e.target.value,
                shopping_item_id: undefined,
                input_unit_id: f?.base_unit_id ?? "",
                location_id: compact ? matchingLocation(catalog,f) : line.location_id,
                reference_guideline_id: "",
                reference_use_by_on: "",
                reference_note: "",
              });
            }}
          >
            <option value="">Chọn thực phẩm</option>
            {catalog.foods.filter(f => f.id === line.food_id || !compact || normalizeName(f.name).includes(normalizeName(foodSearch))).map((f) => (
              <option value={f.id} key={f.id}>
                {f.name} ({f.unit_symbol})
              </option>
            ))}
          </select>
        </Field>
        {onCreateFood && <button type="button" className="text-btn" disabled={disabled} onClick={()=>onCreateFood(foodSearch.trim())}>
          <Plus size={16}/> {foodSearch.trim() ? `Thêm tên mới: ${foodSearch.trim()}` : "Thêm tên thực phẩm mới"}
        </button>}
        </div>
      ) : (
        <p className="strong">{food?.name}</p>
      )}
      <div className="form-grid">
        <Field label="Số lượng">
          <input
            type="number"
            step="any"
            min="0.000001"
            max="999999999"
            inputMode="decimal"
            placeholder={food?.dimension === "count" ? "VD: 2" : "VD: 500"}
            required
            value={line.quantity_input}
            onChange={(e) => patch({ quantity_input: e.target.value })}
          />
        </Field>
        <Field label="Đơn vị">
          <select
            required
            value={line.input_unit_id}
            onChange={(e) => patch({ input_unit_id: e.target.value })}
          >
            <option value="">Chọn đơn vị</option>
            {catalog.units
              .filter((u) => !food || u.dimension === food.dimension)
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.symbol}
                </option>
              ))}
          </select>
        </Field>
      </div>
      {compact && food && <div className="pills quick-quantities" aria-label="Lượng gợi ý">
        {((food.dimension === "count" ? [[1,food.unit_symbol],[2,food.unit_symbol],[6,food.unit_symbol]] :
          food.dimension === "mass" ? [[100,"g"],[250,"g"],[500,"g"],[1,"kg"]] :
          [[100,"ml"],[250,"ml"],[500,"ml"],[1,"l"]]) as [number,string][]).map(([q,symbol])=>{
          const u=catalog.units.find(u=>u.symbol===symbol && u.dimension===food.dimension);
          return u && <button key={symbol+q} type="button" className="chip" onClick={()=>patch({quantity_input:String(q),input_unit_id:u.id})} disabled={disabled}>{q} {symbol}</button>;
        })}
      </div>}
      {food && Number(line.quantity_input)>0 && (()=>{
        const u=catalog.units.find(u=>u.id===line.input_unit_id);
        const base=catalog.units.find(u=>u.id===food.base_unit_id);
        const amount=Number(line.quantity_input)*Number(u?.factor_to_base ?? 1)/Number(base?.factor_to_base ?? 1);
        return u && base && Number(u.factor_to_base)!==Number(base.factor_to_base) ?
          <small className="muted">Quy đổi trong kho: {number(amount)} {base.symbol}</small> : null;
      })()}
      <label className="check-label">
        <input
          type="checkbox"
          checked={line.is_estimated}
          onChange={(e) => patch({ is_estimated: e.target.checked })}
        />{" "}
        Đây là lượng ước tính (không chắc chắn)
      </label>
      <div className="form-grid">
        <Field label="Vị trí bảo quản">
          <select
            required
            value={line.location_id}
            onChange={(e) =>
              patch({
                location_id: e.target.value,
                reference_guideline_id: "",
                reference_use_by_on: "",
                reference_note: "",
              })
            }
          >
            {catalog.locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Hạn thật trên nhãn"
          hint="Bỏ trống nếu không có thông tin."
        >
          <input
            type="date"
            value={line.actual_expiry_on}
            onChange={(e) => patch({ actual_expiry_on: e.target.value })}
          />
        </Field>
      </div>
      <details open={!compact || undefined}>
        <summary>Ngày mua/nhập và giá (không bắt buộc)</summary>
        <div className="form-grid" style={{marginTop:10}}>
        <Field label="Ngày mua/nhập">
          <input
            type="date"
            value={line.acquired_on}
            max={today()}
            required
            onChange={(e) =>
              patch({
                acquired_on: e.target.value,
                reference_guideline_id: "",
                reference_use_by_on: "",
                reference_note: "",
              })
            }
          />
        </Field>
        <Field label="Tổng giá (VNĐ, nếu biết)">
          <input
            type="number"
            min="0"
            step="1"
            value={line.total_price}
            placeholder="Không bắt buộc"
            onChange={(e) => patch({ total_price: e.target.value })}
          />
        </Field>
        </div>
      </details>
      {shoppingItems && (
        <Field
          label="Đối chiếu với danh sách mua (tùy chọn)"
          hint="Chỉ liên kết nếu bạn xác nhận đây là cùng lần mua; mục đã nhập kho không được nhập lại."
        >
          <select
            value={line.shopping_item_id ?? ""}
            onChange={(e) =>
              patch({ shopping_item_id: e.target.value || undefined })
            }
          >
            <option value="">Không liên kết</option>
            {shoppingItems
              .filter((i) => i.food_id === line.food_id && !i.imported_at)
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {i.food_name} · {number(i.needed_qty_base)} {i.unit_symbol}{" "}
                  {i.checked_at ? "(đã đánh dấu)" : "(chưa đánh dấu)"}
                </option>
              ))}
          </select>
        </Field>
      )}
      <details open={!!line.reference_use_by_on}>
        <summary>Mốc bảo quản tham khảo (không phải hạn thật)</summary>
        <div className="stack small-stack">
          <p className="muted">
            Không dùng mốc ước tính để khẳng định thực phẩm an toàn. Kiểm tra
            tình trạng bảo quản thực tế.
          </p>
          {applicable.map((g) => (
            <div className="notice" key={g.id}>
              <Info size={19} />
              <div>
                <b>
                  {g.duration_days} ngày · {g.preparation_state}
                </b>
                <p>{g.notes}</p>
                <p>
                  Nguồn:{" "}
                  <a href={g.source_url} target="_blank" rel="noreferrer">
                    {g.source_title}
                  </a>
                </p>
                <button
                  type="button"
                  className="btn secondary small"
                  onClick={() => {
                    if (
                      window.confirm(
                        "Bạn xác nhận thực phẩm và điều kiện bảo quản phù hợp chính xác với hướng dẫn này?",
                      )
                    )
                      patch({
                        reference_use_by_on: plusDays(
                          line.acquired_on,
                          g.duration_days,
                        ),
                        reference_guideline_id: g.id,
                        reference_note: "",
                      });
                  }}
                >
                  Áp dụng tham khảo
                </button>
              </div>
            </div>
          ))}
          {guidesLoaded && food && !applicable.length && (
            <small className="muted">
              Chưa có hướng dẫn nguồn đã xác minh cho vị trí này.
            </small>
          )}
          <Field label="Mốc do bạn xác nhận">
            <input
              type="date"
              value={line.reference_use_by_on}
              onChange={(e) =>
                patch({
                  reference_use_by_on: e.target.value,
                  reference_guideline_id: "",
                })
              }
            />
          </Field>
          {line.reference_use_by_on && !line.reference_guideline_id && (
            <Field label="Nguồn/ghi chú tham khảo">
              <input
                required
                maxLength={500}
                value={line.reference_note}
                onChange={(e) => patch({ reference_note: e.target.value })}
              />
            </Field>
          )}
        </div>
      </details>
    </section>
  );
}
function FoodImageInput({ image, onChange, busy, onBusy, onError }: {
  image:FoodImage|null; onChange:(image:FoodImage|null)=>void; busy:boolean;
  onBusy:(b:boolean)=>void; onError:(s:string)=>void;
}) {
  const choose=async(file?:File)=>{
    if(!file)return;
    onBusy(true);onError("");
    try{onChange(await prepareFoodImage(file));}
    catch(e){onError(String((e as Error).message));}
    finally{onBusy(false);}
  };
  return <section className="stack small-stack">
    {image && <img className="scan-preview" src={"data:image/png;base64,"+image.data} alt="Xem trước ảnh thực phẩm"/>}
    <label className="upload label-upload">
      <ImagePlus size={21}/>
      <b>Chọn/chụp ảnh thực phẩm (tùy chọn)</b>
      <span>Ảnh được thu nhỏ trên máy, chỉ thành viên kho được xem.</span>
      <input type="file" aria-label="Ảnh thực phẩm" accept="image/jpeg,image/png,image/webp" disabled={busy}
        onChange={e=>{void choose(e.target.files?.[0]);e.target.value="";}}/>
    </label>
    <label className="text-btn">
      Chụp bằng camera điện thoại
      <input type="file" aria-label="Chụp ảnh thực phẩm" accept="image/*" capture="environment" disabled={busy}
        onChange={e=>{void choose(e.target.files?.[0]);e.target.value="";}}/>
    </label>
    {busy && <small className="muted">Đang thu nhỏ ảnh...</small>}
    {image && <button type="button" className="btn small secondary" onClick={()=>onChange(null)}>Bỏ ảnh đã chọn</button>}
  </section>;
}
function FoodForm({
  catalog,api,path,onDone,initialName=""
}: {
  catalog: Catalog; api: Api; path: string; onDone: (f: Row) => void; initialName?:string;
}) {
  const [name,setName]=useState(initialName),
    [category,setCategory]=useState(catalog.categories.find(c=>c.name==="Khác")?.id??catalog.categories[0]?.id??""),
    [unit,setUnit]=useState(catalog.units.find(u=>u.symbol==="g")?.id??""),
    [image,setImage]=useState<FoodImage|null>(null),
    [preparing,setPreparing]=useState(false),
    [imageError,setImageError]=useState("");
  const a=useAction();
  return <form className="stack" onSubmit={e=>{
    e.preventDefault();
    if(preparing)return;
    void a.run(async()=>{
      const f=await api(path+"/foods",{method:"POST",body:{name,category_id:category,base_unit_id:unit,...(image?{image}:{})}});
      onDone(f);
    });
  }}>
    <Field label="Tên thực phẩm mới"><input required maxLength={150} value={name} autoFocus onChange={e=>setName(e.target.value)}/></Field>
    <div className="form-grid">
      <Field label="Nhóm thực phẩm"><select required value={category} onChange={e=>setCategory(e.target.value)}>
        {catalog.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
      </select></Field>
      <Field label="Kiểu đo lượng" hint="Khi nhập kho, bạn chọn g/kg, ml/l hoặc cái/quả tương ứng.">
        <select required value={unit} onChange={e=>setUnit(e.target.value)}>
          {catalog.units.filter(u=>Number(u.factor_to_base)===1).map(u=><option key={u.id} value={u.id}>{u.dimension==="mass"?"Khối lượng":u.dimension==="volume"?"Thể tích":"Đếm"} ({u.symbol})</option>)}
        </select>
      </Field>
    </div>
    <FoodImageInput image={image} onChange={setImage} busy={preparing} onBusy={setPreparing} onError={setImageError}/>
    <Result error={imageError||a.error} success={a.success}/>
    <button className="btn primary" disabled={a.busy||preparing}>Thêm và chọn thực phẩm</button>
  </form>;
}
const methodNames:Record<string,string> = {manual:"Nhập nhanh",receipt:"Hóa đơn (bản nháp cũ)",barcode:"Mã vạch (bản nháp cũ)",photo:"Ảnh (bản nháp cũ)",purchase:"Mua sắm"};
export function IntakeMenu(p: PageProps & { onClose: () => void }) {
  const {api,space,onClose,refresh}=p;
  const path=`/spaces/${space.id}`;
  const resource=useResource<Catalog>(()=>api(path+"/catalog"),[path,api]);
  const [method,setMethod]=useState("manual"),
    [lines,setLines]=useState<Line[]>([]),
    [draft,setDraft]=useState<Row|null>(null),
    [newFood,setNewFood]=useState<{index:number;name:string}|null>(null),
    [created,setCreated]=useState<Row[]>([]),
    [history,setHistory]=useState(false),
    [ack,setAck]=useState(false);
  const a=useAction();
  const key=useRef(crypto.randomUUID());
  const c:Catalog|null=resource.value ? {...resource.value,foods:[...resource.value.foods,...created.filter(f=>!resource.value!.foods.some(x=>x.id===f.id))].sort((a,b)=>a.name.localeCompare(b.name,"vi")) as Catalog["foods"]} : null;
  useEffect(()=>{if(resource.value)setLines(ls=>ls.length?ls:[blankLine(resource.value!)]);},[resource.value]);
  const pending=useResource<Row[]>(()=> history?api(path+"/intake-batches"):Promise.resolve([]),[path,history]);
  const shopping=useResource(()=>method==="receipt"?api(path+"/shopping-lists"):Promise.resolve({items:[]}),[path,method]);
  const dirty=()=>{setDraft(d=>d?{...d,dirty:true}:d);a.clear();};
  const resume=async(d:Row)=>{
    if((lines.some(l=>l.food_id||l.quantity_input)||draft) && !window.confirm("Mở một bản nháp khác? Các chỉnh sửa chưa lưu ở đây sẽ bị bỏ."))return;
    await a.run(async()=>{
      const {batch,lines:raw}=await api(path+"/intake-batches/"+d.id);
      setMethod(batch.method);setDraft(batch);setAck(false);setHistory(false);setNewFood(null);
      setLines(raw.map((l:Row)=>({
        food_id:l.food_id??"",location_id:l.location_id??"",quantity_input:String(l.quantity_input??""),
        input_unit_id:l.input_unit_id??"",is_estimated:l.is_estimated,acquired_on:l.acquired_date,
        actual_expiry_on:l.expiry_date??"",reference_use_by_on:l.reference_date??"",
        reference_note:l.reference_note??"",reference_guideline_id:l.reference_guideline_id??"",
        total_price:l.total_price==null?"":String(l.total_price),shopping_item_id:l.shopping_item_id??undefined,
      })));
    },"Đã mở bản nháp.");
  };
  const save=async()=>{
    if(draft&&!draft.dirty)return draft;
    const body={method,lines:lines.map(serializeLine),...(draft?{revision:draft.revision}:{})};
    const next=draft?await api(path+"/intake-batches/"+draft.id,{method:"PUT",body}):
      await api(path+"/intake-batches",{method:"POST",body,key:key.current});
    setDraft(next);return next;
  };
  const submit=async(e:React.FormEvent<HTMLFormElement>)=>{
    e.preventDefault();
    if(!c||!lines.length||newFood)return;
    const confirm=((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement|null)?.value==="confirm";
    await a.run(async()=>{
      for(const [i,l] of lines.entries()){
        const value=Number(l.quantity_input);
        if(!Number.isFinite(value)||value<=0||value>999999999||Math.abs(value*1e6-Math.round(value*1e6))>=1e-3)
          throw new Error(`Dòng ${i+1}: nhập số lượng dương, tối đa 6 chữ số thập phân.`);
      }
      const next=await save();
      if(confirm){
        await api(path+"/intake-batches/"+next.id+"/confirm",{
          method:"POST",body:{revision:next.revision,acknowledge_duplicate_source:ack}
        });
        refresh();onClose();
      }else if(history)pending.refresh();
    },confirm?"Đã nhập vào kho.":"Đã lưu bản nháp, kho chưa thay đổi.");
  };
  return <Modal title="Nhập nhanh thực phẩm" subtitle="Chọn thực phẩm, lượng và nơi bảo quản. Kiểm tra rồi xác nhận để nhập vào kho." wide onClose={onClose}>
    {resource.loading&&!c?<Loading/>:!c?<ErrorBox error={resource.error}/>:<>
      <div className="row between">
        <small className="muted">{method==="manual"?"Nhập nhanh bằng tay":methodNames[method]??method}</small>
        <button type="button" className="btn secondary small" disabled={a.busy} onClick={()=>setHistory(!history)}>
          <History size={16}/> Bản nháp và lịch sử
        </button>
      </div>
      {history && <section className="card inset stack small-stack">
        {pending.loading?<Loading/>:pending.error?<ErrorBox error={pending.error}/>:pending.value?.length?pending.value.map(d=><div className="row between" key={d.id}>
          <div>{methodNames[d.method]??d.method}<small className="muted"> · {new Date(d.created_at).toLocaleString("vi-VN")} · {d.status==="draft"?"Nháp":d.status==="confirmed"?"Đã nhập":"Đã hủy"}</small></div>
          {d.status==="draft" && <button type="button" className="btn small" disabled={a.busy} onClick={()=>void resume(d)}>Mở lại</button>}
        </div>):<Empty title="Chưa có lịch sử"/>}
      </section>}
      {newFood && <section className="card inset stack">
        <div className="row between"><h3>Tạo thực phẩm mới cho dòng {newFood.index+1}</h3>
          <button type="button" className="text-btn" onClick={()=>setNewFood(null)}>Hủy</button>
        </div>
        <FoodForm key={newFood.index+newFood.name} catalog={c} api={api} path={path} initialName={newFood.name}
          onDone={f=>{
            setCreated(old=>[...old,f]);const index=newFood.index;
            setLines(old=>old.map((l,j)=>j===index?{...l,food_id:f.id,input_unit_id:f.base_unit_id,location_id:matchingLocation(c,f),reference_guideline_id:"",reference_use_by_on:"",reference_note:""}:l));
            setNewFood(null);dirty();
          }}/>
      </section>}
      <form onSubmit={submit} className="stack">
        <fieldset disabled={a.busy||!!newFood} style={{border:0,padding:0,margin:0,minWidth:0}} className="stack">
          {lines.map((line,i)=><LineEditor key={i} catalog={c} line={line} lIndex={i} path={path} api={api} compact
            disabled={a.busy||!!newFood} shoppingItems={method==="receipt"?shopping.value?.items:undefined}
            onCreateFood={name=>setNewFood({index:i,name})}
            onChange={line=>{setLines(ls=>ls.map((l,j)=>j===i?line:l));dirty();}}
            onRemove={lines.length>1?()=>{setLines(ls=>ls.filter((_,j)=>i!==j));dirty();}:undefined}/>)}
          <button className="btn secondary" type="button" disabled={lines.length>=100} onClick={()=>{setLines(l=>[...l,blankLine(c)]);dirty();}}>
            <Plus size={18}/> Thêm dòng thực phẩm
          </button>
          {["receipt","photo"].includes(method) && <label className="check-label"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/> Đây là một lần mua khác nếu có bản nhập tương tự.</label>}
          <div className="notice"><Info size={20}/><div>{draft&&!draft.dirty?"Bản nháp đã lưu. ":""}Kho chỉ thay đổi khi bấm Xác nhận nhập kho. Hạn thật có thể để trống nếu chưa biết.</div></div>
          <div className="button-row">
            <button className="btn primary" type="submit" name="action" value="confirm"><Check size={20}/> Xác nhận nhập kho</button>
            <button className="btn secondary" type="submit" name="action" value="draft">{draft?"Cập nhật bản nháp":"Lưu bản nháp"}</button>
          </div>
        </fieldset>
        <Result error={a.error} success={a.success}/>
      </form>
      {draft&&<button className="text-btn danger-text" disabled={a.busy} onClick={()=>void a.run(async()=>{
        await api(path+"/intake-batches/"+draft.id,{method:"DELETE"});setDraft(null);setLines([blankLine(c)]);setMethod("manual");setAck(false);key.current=crypto.randomUUID();if(history)pending.refresh();
      },"Đã hủy bản nháp.")}>Hủy bản nháp</button>}
    </>}
  </Modal>;
}
const categoryIcon:Record<string,string>={"Rau củ":"🥬","Trái cây":"🍎","Thịt và cá":"🍗","Trứng và sữa":"🥛","Ngũ cốc và đồ khô":"🌾","Gia vị":"🧂","Đồ uống":"🥤","Thực phẩm đông lạnh":"🧊"};
export function FoodCover({food,api,path,className=""}:{food:Row;api:Api;path:string;className?:string}) {
  const [pic,setPic]=useState(""),[visible,setVisible]=useState(false);
  const outer=useRef<HTMLDivElement>(null);
  const fid=food.food_id??food.id;
  const name=String(food.food_name??food.name??"Thực phẩm");
  useEffect(()=>{
    if(!outer.current||!("IntersectionObserver" in window)){setVisible(true);return;}
    const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:"150px"});
    observer.observe(outer.current);return()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    let active=true;setPic("");
    if(visible&&fid&&food.has_image)api(path+"/foods/"+fid+"/image").then((x:FoodImage)=>{if(active&&x.mime_type==="image/png")setPic("data:image/png;base64,"+x.data);}).catch(()=>{});
    return ()=>{active=false;};
  },[fid,food.has_image,api,path,visible]);
  // Inventory summary.space_id identifies the pantry, not food ownership.
  // food_space_id is explicitly null for public catalog foods.
  const foodScope=Object.hasOwn(food,"food_space_id")?food.food_space_id:food.space_id;
  const staticPic=foodScope==null?imageFor(name):null;
  return <div ref={outer} className={"cover "+className}>
    {pic?<img src={pic} alt={name} loading="lazy" decoding="async"/>:
      staticPic?<img src={"/foods/"+staticPic+".webp"} alt={`Ảnh minh họa ${name}`} loading="lazy" decoding="async"/>:
      <div className="cover-fallback food-category-fallback"><span aria-hidden="true">{categoryIcon[food.category]??"🛒"}</span><small>Minh họa nhóm {food.category??"thực phẩm"}</small></div>}
  </div>;
}
function ChangeFoodImage({food,api,path,refresh}:{food:Row;api:Api;path:string;refresh:()=>void}){
  const [image,setImage]=useState<FoodImage|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const a=useAction();
  return <section className="card inset stack small-stack">
    <h3>Ảnh thực phẩm</h3>
    <FoodCover food={food} api={api} path={path}/>
    <FoodImageInput image={image} onChange={setImage} busy={busy} onBusy={setBusy} onError={setError}/>
    <div className="button-row">
      <button type="button" className="btn small primary" disabled={!image||busy||a.busy} onClick={()=>void a.run(async()=>{
        await api(path+"/foods/"+food.food_id+"/image",{method:"PUT",body:{image}});setImage(null);refresh();
      },"Đã cập nhật ảnh.")}>Lưu ảnh</button>
      {food.has_image && <button type="button" className="btn small secondary" disabled={busy||a.busy} onClick={()=>void a.run(async()=>{
        await api(path+"/foods/"+food.food_id+"/image",{method:"PUT",body:{image:null}});setImage(null);refresh();
      },"Đã xóa ảnh riêng.")}>Xóa ảnh riêng</button>}
    </div>
    <Result error={error||a.error} success={a.success}/>
  </section>;
}
export function Pantry(p: PageProps) {
  const { api, space, onIntake } = p;
  const path = `/spaces/${space.id}`;
  const inventory = useResource(() => api(path + "/inventory"), [path, api]);
  const catalog = useResource<Catalog>(
    () => api(path + "/catalog"),
    [path, api],
  );
  const [search, setSearch] = useState(""),
    [cat, setCat] = useState("Tất cả"),
    [filter, setFilter] = useState("all"),
    [selected, setSelected] = useState<string | null>(null),
    [newFood, setNewFood] = useState(false),
    [ledger, setLedger] = useState(false),
    [savedNotice, setSavedNotice] = useState("");
  const data = inventory.value,
    c = catalog.value;
  useEffect(()=>{
    if(!inventory.loading && data && selected && !data.summary.some((f:Row)=>f.food_id===selected))setSelected(null);
  },[inventory.loading,data,selected]);
  if ((inventory.loading && !data) || (catalog.loading && !c)) return <Loading />;
  if (!data || !c) return <ErrorBox error={inventory.error || catalog.error} />;
  const summary: Row[] = data.summary;
  const lots: Row[] = data.lots;
  const filtered = summary.filter(
    (f) =>
      normalizeName(f.food_name).includes(normalizeName(search)) &&
      (cat === "Tất cả" || f.category === cat) &&
      (filter === "all" ||
        (filter === "near" &&
          lots.some(
            (l) =>
              l.food_id === f.food_id &&
              (l.expiry_date || l.reference_date) &&
              (l.expiry_date || l.reference_date) <= plusDays(l.local_today ?? today(), 3),
          )) ||
        (filter === "expired" && lots.some(l=>l.food_id===f.food_id && actualExpired(l))) ||
        (filter === "pastReference" && lots.some(l=>l.food_id===f.food_id && pastReference(l))) ||
        (filter === "low" &&
          data.low.some((l: Row) => l.food_id === f.food_id))),
  );
  const selectedFood = summary.find((f) => f.food_id === selected);
  const dueLots=lots.filter(l=>(l.expiry_date||l.reference_date)&&(l.expiry_date||l.reference_date)<=plusDays(l.local_today??today(),3)).length;
  const expired=lots.filter(actualExpired), past=lots.filter(pastReference);
  return (
    <>
      <Result error="" success={savedNotice}/>
      {!!expired.length && <div className="notice error" role="status">
        <AlertTriangle size={20}/><div className="stack small-stack" style={{minWidth:0}}>
          <b>{expired.length} lô thực phẩm đã hết hạn trên nhãn</b>
          <span>Không dùng các lô này để nấu. Mở lô và xác nhận loại bỏ để trừ kho; hệ thống không tự xóa.</span>
          <button type="button" className="btn small secondary" onClick={()=>{setFilter("expired");setCat("Tất cả");setSearch("");}}>Xem lô hết hạn</button>
        </div>
      </div>}
      {!!past.length && <div className="notice" role="status">
        <Info size={20}/><div className="stack small-stack" style={{minWidth:0}}>
          <b>{past.length} lô đã qua mốc bảo quản tham khảo</b>
          <span>Đây không phải hạn trên nhãn. Kiểm tra tình trạng trước khi quyết định sử dụng hoặc loại bỏ.</span>
          <button type="button" className="btn small secondary" onClick={()=>{setFilter("pastReference");setCat("Tất cả");setSearch("");}}>Xem lô qua mốc tham khảo</button>
        </div>
      </div>}
      <div className="inventory-overview" aria-label="Tổng quan tủ thực phẩm">
        <div className="inventory-stat"><span className="stat-icon"><Refrigerator size={20}/></span><div><strong>{summary.length}</strong><small>Loại thực phẩm</small></div></div>
        <div className="inventory-stat"><span className="stat-icon"><Layers3 size={20}/></span><div><strong>{lots.length}</strong><small>Lô trong kho</small></div></div>
        <div className="inventory-stat warm"><span className="stat-icon"><Clock3 size={20}/></span><div><strong>{dueLots}</strong><small>Lô gần/qua mốc</small></div></div>
      </div>
      <div className="toolbar pantry-toolbar">
        <div className="searchbox">
          <Search size={19} />
          <input
            aria-label="Tìm thực phẩm"
            placeholder="Tìm trong tủ thực phẩm..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Lọc trạng thái"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">Tất cả trạng thái</option>
          <option value="near">Gần/đã qua hạn hoặc mốc</option>
          <option value="expired">Hết hạn trên nhãn</option>
          <option value="pastReference">Qua mốc tham khảo</option>
          <option value="low">Dưới ngưỡng</option>
        </select>
        {space.role !== "viewer" && (
          <button className="btn primary" onClick={onIntake}>
            <Plus size={18} /> Thêm thực phẩm
          </button>
        )}
      </div>
      <div className="button-row" style={{ marginBottom: 12 }}>
        <button className="btn secondary small" onClick={() => setLedger(true)}>
          <History size={17} /> Lịch sử nhập/xuất
        </button>
      </div>
      <div className="pills filter-pills">
        {["Tất cả", ...c.categories.map((x) => x.name)].map((name) => (
          <button
            key={name}
            className={"chip " + (cat === name ? "on" : "")}
            onClick={() => setCat(name)}
          >
            {name}
          </button>
        ))}
      </div>
      {filtered.length ? (
        <div className="food-grid">
          {filtered.map((f) => {
            const fl = lots.filter((l) => l.food_id === f.food_id);
            return (
              <button
                className="card food-card"
                key={f.food_id}
                onClick={() => setSelected(f.food_id)}
              >
                <FoodCover food={f} api={api} path={path} />
                <div className="food-content">
                  <span className="eyebrow">{f.category}</span>
                  <h3>{f.food_name}</h3>
                  <strong>
                    <Qty
                      {...displayQuantity(f.total_qty,f.unit_symbol)}
                      estimated={Number(f.estimated_total_qty) > 0}
                    />
                  </strong>
                  <small>
                    {fl.length} lô · có thể dùng theo dữ liệu:{" "}
                    {number(displayQuantity(f.available_qty,f.unit_symbol).qty)} {displayQuantity(f.available_qty,f.unit_symbol).unit}
                  </small>
                  <div className="pills">{fl.length>0 && <Expiry lot={fl.find(actualExpired)??fl[0]} />}</div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="card pantry-empty">
          <Empty
            title={
              summary.length
                ? "Không có thực phẩm phù hợp"
                : "Tủ thực phẩm còn trống"
            }
            description={
              summary.length
                ? "Thử đổi bộ lọc hoặc từ khóa."
                : "Bắt đầu bằng cách nhập vài món đang có ở nhà."
            }
            action={
              space.role !== "viewer" ? (
                <button className="btn primary" onClick={onIntake}>
                  <Plus size={18} /> Nhập thực phẩm
                </button>
              ) : undefined
            }
          />
        </div>
      )}
      {space.role !== "viewer" && (
        <p>
          <button className="text-btn" onClick={() => setNewFood(true)}>
            + Quản lý tên thực phẩm mới
          </button>
        </p>
      )}
      {ledger && (
        <LedgerDialog api={api} path={path} onClose={() => setLedger(false)} />
      )}
      {newFood && (
        <Modal title="Thêm tên thực phẩm" onClose={() => setNewFood(false)}>
          <FoodForm
            catalog={c}
            api={api}
            path={path}
            onDone={() => {
              catalog.refresh();
              setNewFood(false);
            }}
          />
        </Modal>
      )}
      {selectedFood && (
        <LotDialog
          food={selectedFood}
          lots={lots.filter((l) => l.food_id === selectedFood.food_id)}
          catalog={c}
          api={api}
          path={path}
          canWrite={space.role !== "viewer"}
          threshold={data.thresholds.find(
            (t: Row) => t.food_id === selectedFood.food_id,
          )}
          onClose={() => setSelected(null)}
          refresh={inventory.refresh}
          onStockSaved={message=>{setSavedNotice(message);p.refreshStockAlerts?.();}}
        />
      )}
    </>
  );
}
function LotDialog({
  food,
  lots,
  catalog,
  api,
  path,
  canWrite,
  threshold,
  onClose,
  refresh,
  onStockSaved,
}: {
  food: Row;
  lots: Row[];
  catalog: Catalog;
  api: Api;
  path: string;
  canWrite: boolean;
  threshold?: Row;
  onClose: () => void;
  refresh: () => void;
  onStockSaved: (message:string) => void;
}) {
  const [selected, setSelected] = useState<Row | null>(null),
    [mode, setMode] = useState("adjust"),
    [amount, setAmount] = useState(""),
    [amountUnit, setAmountUnit] = useState(food.unit_symbol),
    [reason, setReason] = useState(""),
    [estimate, setEstimate] = useState(false),
    [allow, setAllow] = useState(false),
    [low, setLow] = useState(String(threshold?.min_qty_base ?? "")),
    [loc, setLoc] = useState(""),
    [expiry, setExpiry] = useState(""),
    [reference, setReference] = useState(""),
    [note, setNote] = useState("");
  const action = useAction(refresh);
  const submitted = useRef({fingerprint:"",key:""});
  const configureMode = (m:string,l:Row,unit:string) => {
    setMode(m);
    setAmount(m==="discard"?"0":m==="adjust"?String(Number(l.remaining_qty)/unitFactor(catalog,unit,food.unit_symbol)):"");
    setReason(m==="discard"?(actualExpired(l)?"Hết hạn trên nhãn":pastReference(l)?"Đã kiểm tra tình trạng và quyết định loại bỏ":"Thực phẩm không còn sử dụng"):
      m==="adjust"?"Điều chỉnh theo số lượng kiểm kê thực tế":m==="consume"?"Đã sử dụng":m==="increase"?"Kiểm kê bổ sung":"");
    setAllow(false);
    setEstimate(Boolean(l.is_estimated));
    action.clear();
  };
  const choose = (l: Row, wantedMode?:string) => {
    setSelected(l);
    setLoc(l.location_id);
    setExpiry(l.expiry_date ?? "");
    setReference(l.reference_date ?? "");
    setNote(l.reference_note ?? "");
    const unit=displayQuantity(l.remaining_qty,food.unit_symbol).unit;
    setAmountUnit(unit);
    configureMode(wantedMode??(actualExpired(l)?"discard":"adjust"),l,unit);
    submitted.current={fingerprint:"",key:""};
  };
  const factor=unitFactor(catalog,amountUnit,food.unit_symbol);
  const entered=amount===""?NaN:roundBase(Number(amount)*factor);
  const current=Number(selected?.remaining_qty??0);
  const targetMode=mode==="adjust"||mode==="discard";
  const delta=targetMode?roundBase(entered-current):mode==="increase"?entered:-entered;
  const validChange=Number.isFinite(delta)&&delta!==0&&Number.isFinite(entered)&&entered>=0&&
    (Number(amount)===0||entered>0)&&
    (mode==="adjust"?entered<current:mode==="discard"?entered<current:mode==="consume"?entered>0&&entered<=current:entered>0)&&Boolean(reason.trim());

  return (
    <Modal
      title={food.food_name}
      subtitle={`${number(food.total_qty)} ${food.unit_symbol} · ${lots.length} lô trong kho`}
      onClose={onClose}
      wide
    >
      <div className="stack">
        {canWrite && food.food_space_id && <ChangeFoodImage food={food} api={api} path={path} refresh={refresh}/>}
        {lots.map((l) => (
          <div className="lot-row" key={l.id}>
            <div>
              <b>
                {number(displayQuantity(l.remaining_qty,l.unit_symbol).qty)} {displayQuantity(l.remaining_qty,l.unit_symbol).unit}
                {l.is_estimated ? " (ước tính)" : ""}
              </b>
              <p>
                {l.location} · Ngày nhập {dayLabel(l.acquired_date)}
              </p>
              <Expiry lot={l} />
              {l.expiry_date && (
                <small> Hạn nhãn: {dayLabel(l.expiry_date)}</small>
              )}
              {l.reference_date && (
                <small> Mốc tham khảo: {dayLabel(l.reference_date)}</small>
              )}
            </div>
            {canWrite && (
              <div className="stack small-stack" style={{maxWidth:"48%"}}>
                {(actualExpired(l)||pastReference(l)) && <button type="button" className="btn small secondary danger-text" style={{minHeight:44}} disabled={action.busy} onClick={()=>choose(l,"discard")}>
                  <Trash2 size={15}/> Loại bỏ
                </button>}
                <button type="button" className="btn small secondary" disabled={action.busy} onClick={() => choose(l)}>
                  Cập nhật lô
                </button>
              </div>
            )}
          </div>
        ))}
        {canWrite && (
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              void action.run(
                () =>
                  api(path + "/thresholds/" + food.food_id, {
                    method: "PUT",
                    body: { min_qty_base: Number(low) },
                  }),
                "Đã lưu ngưỡng cảnh báo.",
              );
            }}
          >
            <Field label={`Ngưỡng sắp hết (${food.unit_symbol})`}>
              <input
                type="number"
                min="0"
                step="0.000001"
                value={low}
                required
                onChange={(e) => setLow(e.target.value)}
              />
            </Field>
            <button className="btn secondary" disabled={action.busy}>
              Lưu ngưỡng
            </button>
          </form>
        )}
        {selected && (
          <section className="card inset">
            <h3>Thay đổi lô đã chọn</h3>
            {actualExpired(selected) && <div className="notice error"><AlertTriangle size={18}/><span>Lô này đã hết hạn trên nhãn. Không sử dụng để nấu; chọn loại bỏ hoặc sửa thông tin hạn nếu nhập sai.</span></div>}
            {pastReference(selected) && <div className="notice"><Info size={18}/><span>Đã qua mốc tham khảo, không đồng nghĩa đã hết hạn trên nhãn. Hãy kiểm tra tình trạng thực tế.</span></div>}
            <div className="pills">
              {["adjust", "consume", "discard", "increase", "details"].filter(m=>!actualExpired(selected)||m==="discard"||m==="details").map(
                (m) => (
                  <button
                    type="button"
                    disabled={action.busy}
                    className={"chip " + (mode === m ? "on" : "")}
                    key={m}
                    onClick={() => configureMode(m,selected,amountUnit)}
                  >
                    {
                      (
                        {
                          consume: "Sử dụng",
                          discard: "Loại bỏ",
                          adjust: "Chỉnh lượng còn lại",
                          increase: "Bổ sung",
                          details: "Hạn & vị trí",
                        } as Row
                      )[m]
                    }
                  </button>
                ),
              )}
            </div>
            {mode === "details" ? (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  void action.run(async () => {
                    await api(path + "/lots/" + selected.id, {
                      method: "PATCH",
                      body: {
                        location_id: loc,
                        actual_expiry_on: expiry || null,
                        reference_use_by_on: reference || null,
                        reference_note: reference ? note || null : null,
                        reference_guideline_id:
                          reference === selected.reference_date
                            ? selected.reference_guideline_id
                            : null,
                      },
                    });
                    setSelected(null);
                    onStockSaved("Đã cập nhật thông tin lô.");
                  }, "Đã cập nhật thông tin lô.");
                }}
              >
                <Field label="Vị trí">
                  <select value={loc} onChange={(e) => setLoc(e.target.value)}>
                    {catalog.locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Hạn trên nhãn">
                  <input
                    type="date"
                    value={expiry}
                    onChange={(e) => setExpiry(e.target.value)}
                  />
                </Field>
                <Field label="Mốc tham khảo">
                  <input
                    type="date"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                  />
                </Field>
                {reference && (
                  <Field label="Ghi chú nguồn">
                    <input
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </Field>
                )}
                <button className="btn primary" disabled={action.busy}>
                  Lưu thông tin
                </button>
              </form>
            ) : (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  if(!validChange)return;
                  const after=roundBase(current+delta), changed=baseQuantityText(Math.abs(delta))+" "+food.unit_symbol;
                  const message=mode==="discard"?
                    `Xác nhận loại bỏ ${changed} ${food.food_name}? Lô sẽ còn ${baseQuantityText(after)} ${food.unit_symbol}; lịch sử loại bỏ được ghi vào thống kê.`:
                    mode==="increase"?`Xác nhận bổ sung ${changed} ${food.food_name} thành lô điều chỉnh mới? Lượng lô hiện tại không đổi.`:
                    `Xác nhận thay đổi ${food.food_name}? Số lượng còn lại của lô sau giao dịch: ${baseQuantityText(after)} ${food.unit_symbol}.`;
                  if (!window.confirm(message)) return;
                  const body={
                    lot_id:selected.id,
                    delta,
                    kind:mode==="increase"?"adjust":mode,
                    reason:reason.trim(),
                    is_estimated:estimate,
                    allow_reference_past:allow,
                    expected_remaining_qty:current,
                    ...(mode==="discard"?{confirm_discard:true}:{}),
                  };
                  const fingerprint=JSON.stringify(body);
                  if(submitted.current.fingerprint!==fingerprint)submitted.current={fingerprint,key:crypto.randomUUID()};
                  void action.run(async () => {
                    await api(path + "/stock-adjustments", {
                      method:"POST",
                      key:submitted.current.key,
                      body,
                    });
                    setSelected(null);
                    onStockSaved(mode==="discard"?"Đã loại bỏ thực phẩm và ghi nhận vào thống kê.":"Đã cập nhật số lượng thực phẩm.");
                  }, "Đã lưu giao dịch kho.");
                }}
              >
                <div className="form-grid">
                  <Field label={mode==="discard"?"Lượng còn lại sau loại bỏ":mode==="adjust"?"Số lượng còn lại":mode==="consume"?"Lượng sử dụng":"Lượng bổ sung"}>
                    <input required type="number" inputMode="decimal" min={targetMode?"0":"0.000001"} step="any"
                      max={mode==="increase"?undefined:current/factor}
                      disabled={action.busy} value={amount} onChange={e=>setAmount(e.target.value)}/>
                  </Field>
                  <Field label="Đơn vị">
                    <select disabled={action.busy} value={amountUnit} onChange={e=>{
                      const next=e.target.value;
                      if(amount!==""&&Number.isFinite(entered))setAmount(String(entered/unitFactor(catalog,next,food.unit_symbol)));
                      setAmountUnit(next);
                    }}>
                      {catalog.units.filter(u=>u.dimension===catalog.units.find(b=>b.symbol===food.unit_symbol)?.dimension).map(u=><option key={u.id} value={u.symbol}>{u.symbol}</option>)}
                    </select>
                  </Field>
                </div>
                {targetMode && <button type="button" className="btn secondary small" disabled={action.busy} onClick={()=>setAmount("0")}>
                  {mode==="discard"?"Loại bỏ toàn bộ lô":"Đặt số lượng còn lại về 0"}
                </button>}
                {mode==="adjust"&&<small className="muted">Chỉnh theo số lượng thực tế, không tính là lãng phí. Nếu vứt thực phẩm, hãy chọn Loại bỏ.</small>}
                {mode==="discard"&&<small className="muted">Số lượng còn lại bằng 0 nghĩa là loại bỏ toàn bộ lô. Chỉ trừ kho khi bạn xác nhận.</small>}
                {Number.isFinite(delta)&&delta!==0&&<p className="muted">{mode==="increase"?"Tạo lô bổ sung: ":"Thay đổi: "}{delta>0?"+":""}{baseQuantityText(delta)} {food.unit_symbol}{mode!=="increase"&&` · Còn lại ${baseQuantityText(roundBase(current+delta))} ${food.unit_symbol}`}</p>}

                <Field label="Lý do thay đổi">
                  <input
                    required
                    maxLength={400}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </Field>
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={estimate}
                    onChange={(e) => setEstimate(e.target.checked)}
                  />{" "}
                  Lượng ước tính
                </label>
                {mode === "consume" &&
                  selected.reference_date &&
                  selected.reference_date < (selected.local_today??today()) &&
                  !selected.expiry_date && (
                    <label className="check-label">
                      <input
                        type="checkbox"
                        checked={allow}
                        onChange={(e) => setAllow(e.target.checked)}
                      />{" "}
                      Tôi đã kiểm tra tình trạng; cho phép lô qua mốc tham khảo
                      (không áp dụng hạn thật).
                    </label>
                  )}
                <button className="btn primary" style={{minHeight:44}} disabled={action.busy||!validChange||(mode==="consume"&&pastReference(selected)&&!allow)}>
                  {mode==="discard"?"Xác nhận loại bỏ":"Ghi nhận thay đổi"}
                </button>
                {action.error&&<button type="button" className="btn secondary small" disabled={action.busy} onClick={()=>{setSelected(null);action.clear();refresh();}}>Tải lại số lượng lô</button>}

              </form>
            )}
          </section>
        )}
        <Result error={action.error} success={action.success} />
      </div>
    </Modal>
  );
}

function LedgerDialog({
  api,
  path,
  onClose,
}: {
  api: Api;
  path: string;
  onClose: () => void;
}) {
  const feed = useResource<Row[]>(() => api(path + "/movements"), [path]);
  const names: Record<string, string> = {
    intake: "Nhập",
    purchase: "Mua hàng",
    cook: "Nấu",
    adjust: "Điều chỉnh",
    discard: "Bỏ đi",
    consume: "Sử dụng",
  };
  return (
    <Modal
      title="Lịch sử nhập và xuất kho"
      subtitle="Giao dịch đã ghi nhận bất biến. Hiển thị tối đa 100 biến động gần nhất."
      onClose={onClose}
      wide
    >
      {feed.loading ? (
        <Loading />
      ) : feed.error ? (
        <ErrorBox error={feed.error} />
      ) : !feed.value?.length ? (
        <Empty title="Chưa có giao dịch" />
      ) : (
        feed.value.map((m) => (
          <div className="row between simple-row" key={m.id}>
            <div>
              <b>
                {m.food_name} · {names[m.kind] ?? m.kind}
              </b>
              <p>
                {m.actor_name} ·{" "}
                {new Date(m.created_at).toLocaleString("vi-VN")}
              </p>
              {m.reason && <small>Lý do: {m.reason}</small>}
            </div>
            <div>
              <strong>
                {Number(m.delta_qty) > 0 ? "+" : ""}
                {number(m.delta_qty)} {m.unit_symbol}
              </strong>
              <p>
                Còn {number(m.quantity_after)} {m.unit_symbol}
                {m.is_estimated ? " (ước tính)" : ""}
              </p>
            </div>
          </div>
        ))
      )}
    </Modal>
  );
}
