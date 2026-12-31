import {DIETARY_GROUPS,GROUP_LABELS,type DietaryGroup} from "../shared/dietary.mjs";
export {GROUP_LABELS,type DietaryGroup};
export function DietaryPicker({value,onChange,title="Điều kiện kiêng",hint}:{value:DietaryGroup[];onChange:(v:DietaryGroup[])=>void;title?:string;hint?:string}){
  return <fieldset style={{margin:0,minWidth:0,border:"1px solid var(--line)",borderRadius:12,padding:12}}>
    <legend>{title}</legend>
    <div className="stack">
      {DIETARY_GROUPS.map(g=><label className="check-label" key={g}>
        <input type="checkbox" checked={value.includes(g)} onChange={e=>onChange(e.target.checked?[...value,g]:value.filter(x=>x!==g))}/>
        {GROUP_LABELS[g]}
      </label>)}
    </div>
    {hint&&<small className="muted">{hint}</small>}
  </fieldset>;
}
export function DietaryResult({data}:{data:Record<string,any>}){
  const groups:DietaryGroup[]=data.dietaryGroups??data.dietary_groups??[];
  const review:Record<string,any>[]=data.needsReview??data.dietary_review??[];
  const temporary:string[]=data.temporaryFoodNames??data.temporary_food_names??[];
  const excluded=data.excludedCount??data.dietary_excluded_count??0;
  const saved=data.savedPreferences??data.saved_preferences;
  const hasSaved=!!saved&&(saved.excluded?.length||saved.disliked?.length||saved.liked?.length);
  if(!groups.length&&!review.length&&!excluded&&!temporary.length&&!hasSaved)return null;
  return <div className="notice stack" role="status">
    {hasSaved&&<div className="stack">
      <b>Khẩu vị đã lưu · {saved.dinerCount} người ăn</b>
      {!!saved.excluded?.length&&<small><b>Cần tránh / dị ứng (đã loại):</b> {saved.excluded.join(", ")}</small>}
      {!!saved.disliked?.length&&<small><b>Không thích (ưu tiên món khác):</b> {saved.disliked.join(", ")}</small>}
      {!!saved.liked?.length&&<small><b>Ưa thích:</b> {saved.liked.join(", ")}</small>}
      <small>Tổng hợp điều kiện từ bạn và người cùng ăn được chọn, không hiện sở thích riêng theo từng người. Không thích không phải dị ứng.</small>
    </div>}
    {groups.length>0&&<div><b>Điều kiện đã áp dụng</b><div className="pills">{groups.map(g=><span key={g} className="pill neutral">{GROUP_LABELS[g]}</span>)}</div></div>}
    {temporary.length>0&&<small>Tránh thêm lượt này: {temporary.join(", ")}</small>}
    {excluded>0&&<small>Đã loại {excluded} công thức có nguyên liệu đã khai báo cần tránh.</small>}
    {review.length>0&&<details><summary><b>{review.length} món cần kiểm tra thành phần (không đưa vào gợi ý)</b></summary><ul>{review.map(r=><li key={r.id}>{r.name}: {r.reasons?.map((x:Record<string,any>)=>x.reason).join("; ")}</li>)}</ul></details>}
    <small>Các công thức được xếp hạng không có điều kiện kiêng được phát hiện trong dữ liệu đã khai báo.</small>
    <small>Không phát hiện theo dữ liệu công thức không đồng nghĩa an toàn dị ứng. Kiểm tra nhãn và thành phần thực tế.</small>
  </div>;
}

/** Soft preferences are warnings, not allergy gates. A disliked recipe may
 * remain selectable when there is no equally available preferred meal. */
export function PreferenceFit({data}:{data:Record<string,any>}){
  const disliked:string[]=data.dislikedFoodNames??[], liked:string[]=data.likedFoodNames??[];
  return disliked.length?<small className="danger-text">Lựa chọn phụ · có nguyên liệu không thích: {disliked.join(", ")}</small>:
    liked.length?<small className="muted">Có nguyên liệu ưa thích: {liked.join(", ")}</small>:null;
}
