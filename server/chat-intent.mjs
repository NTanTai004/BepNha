import { normalized } from "../shared/dietary.mjs";
const plain=x=>normalized(x).normalize("NFD").replace(/\p{M}/gu,"").replace(/đ/g,"d");

// Scope this intent to questions about the assistant/application itself, not
// broad cooking questions like "hãy giới thiệu 3 món chay".
export function wantsAppGuide(question){
 const n=plain(question);
 const subject=/(?:^| )(?:ban|tro ly|ai|bep nha|app|ung dung)(?: |$)/.test(n);
 const guide=/(?:co the (?:giup|lam|ho tro)(?: (?:toi|minh|em|duoc|nhung))? (?:gi|duoc gi)|giup (?:toi |minh |em )?(?:gi|duoc gi)|lam duoc gi|ho tro (?:gi|duoc gi)|ban la ai|ban la (?:tro ly|ai) (?:cua|cho|dung)|ban (?:co phai|la) (?:tro ly|ai))/.test(n);
 const appSubject=/(?:^| )(?:bep nha|app|ung dung|tro ly)(?: |$)/.test(n);
 const appHelp=/(?:chuc nang|tinh nang|cach su dung|cach dung|su dung (?:app|ung dung)|huong dan su dung)/.test(n);
 return subject&&(guide||(appSubject&&appHelp));
}
export const appGuideAnswer = `Mình là trợ lý Bếp Nhà! Mình có thể giúp bạn:
- Kiểm tra thực phẩm trong kho, tìm nguyên liệu gần đến hạn và gợi ý nên ưu tiên dùng gì.
- Gợi ý món ăn dựa trên công thức đã lưu, số phần, khẩu vị và lượng nguyên liệu đang có; chỉ ra phần còn thiếu.
- Tìm công thức mới từ Internet (TheMealDB) kèm nguồn ngay cả khi kho trống, hoặc tạo một bản nháp công thức khi bạn chọn món. Bạn có thể sửa rồi xác nhận lưu vào thư viện.
- Hỗ trợ lên thực đơn cho một bữa, một ngày hoặc cả tuần, xem nguyên liệu cần mua và giải thích cách sử dụng các chức năng.
- Hướng dẫn bạn quản lý kho chung, danh sách mua sắm và tùy chỉnh điều kiện nấu.

Mình chỉ tư vấn và tạo bản nháp khi được yêu cầu; không tự ý trừ kho, lưu công thức, gửi tin nhắn hay thay đổi dữ liệu. Muốn thử ngay, bạn có thể hỏi: “Tối nay ăn gì từ kho hiện tại?” hoặc “Gợi ý 3 món chay đơn giản”.`;

// A food/cooking question independent of stock gets a small, preference-only
// prompt. Explicit pantry/expiry/meal-plan/shopping questions always stay on
// the verified-data path. Unknown intents remain on the normal assistant path.
export function wantsGeneralCooking(question){
 const n=plain(question);
 if(/(?:^| )(?:con mon gi|con mon nao|mon nao con|trong kho|tu kho|theo kho|kho hien tai|kho cua|ton kho|het han|sap het|nguyen lieu (?:dang |hien )?co|thuc pham (?:dang |hien )?co|thuc don (?:da|dang|hien)|ke hoach (?:da|dang|hien)|danh sach mua|mua them|dung truoc|bao nhieu.*con)(?: |$)/.test(n))return false;
 return /(?:^| )(?:(?:goi y|lap|len|xay dung|de xuat) thuc don|cach (?:nau|lam|che bien|chien|ran|hap|nuong|uop|xao|luoc|kho|bao quan|cat|so che)|lam sao (?:de )?|huong dan|cong thuc|mon gi|an gi|goi y|thay the|tai sao|vi sao|nen (?:dung|nau|an|chon)|nau nhu the nao|la gi|co the (?:an|nau|lam|dung|thay)|giup (?:toi|minh|em) (?:nau|lam|chien|ran|che bien)|noi chien khong dau|lam the nao|chao ban|cam on|xin chao|hello|hi|hey|ban (?:co biet|biet|nghi|co the|la|co phai|se|giup)|toi (?:muon biet|thich|khong thich|dang tim)|minh (?:muon biet|thich)|giai thich|noi them|vi du|duoc khong|the nao|neu |vay |mon do|cach khac)(?: |$)/.test(n);
}

// Detect a create request referring to previously named dishes. We never turn
// a plural or demonstrative into an invented single recipe.
export function referencedRecipeRequest(question){
 const n=plain(question);
 const ordinalOnly=n.match(/^(?:chon )?(?:mon|cong thuc) (?:thu )?([1-9]|nhat|hai|ba)(?: nhe| di)?$/);
 if(ordinalOnly){const t=ordinalOnly[1];return {kind:"single",index:Number(t)||({nhat:1,hai:2,ba:3}[t])};}
 if(!/(?:^| )(?:tao|viet|soan|sinh|them|lap|thiet ke)\b/.test(n)||!/(?:^| )cong thuc(?: |$)/.test(n))return null;
 if(/(?:^| )(?:khong|dung) (?:can |muon |hay )?(?:tao|viet|soan|sinh|them)(?: |$)/.test(n))return null;
 const plural=/(?:^| )(?:[2-9]\d*|[1-9]\d+|hai|ba|bon|nam|sau|bay|tam|chin|muoi|cac|nhung|tat ca|ca ba|ca hai|vai) (?:mon|cong thuc)(?: |$)/.test(n);
 const refer=/(?:^| )(?:mon (?:do|nay|tren|vua|thu)|cong thuc (?:do|nay|tren|vua)|(?:do|nay|tren) (?:cho|voi)|vua (?:goi y|neu|tim)|o tren)(?: |$)/.test(n);
 if(plural&&refer)return {kind:"multiple",refer};
 if(refer){
   const index=n.match(/(?:mon|cong thuc) (?:thu )?([1-9])(?: |$)/)?.[1];
   const ordinal=n.match(/(?:mon|cong thuc) thu (nhat|hai|ba)(?: |$)/)?.[1];
   return {kind:"single",index:index?Number(index):ordinal?({nhat:1,hai:2,ba:3}[ordinal]):null};
 }
 return null;
}

// High precision lexical guard for explicit named dishes. This is not a
// general semantic evaluator: it only rejects demonstrably unrelated answers
// for known targets, without rewriting the answer or treating a model as truth.
export function matchesExplicitDish(question,answer){
 const q=plain(question),a=plain(answer),has=(text,term)=>(" "+text+" ").includes(" "+term+" ");
 const targets=[
  {q:["ga ran","ga chien","fried chicken"],a:["ga ran","ga chien","chien ga","ran ga","fried chicken"],all:["ga"],method:["ran","chien","fried"]},
  {q:["ga nuong","grilled chicken"],a:["ga nuong","grilled chicken"],all:["ga"],method:["nuong","grill","grilled"]},
  {q:["pho bo","beef pho"],a:["pho bo","beef pho"],all:["pho","bo"]},
  {q:["com chien","fried rice"],a:["com chien","com rang","fried rice"],all:["com"],method:["chien","rang"]},
  {q:["bun bo"],a:["bun bo"],all:["bun","bo"]},
  {q:["bun rieu"],a:["bun rieu"],all:["bun","rieu"]},
  {q:["banh mi"],a:["banh mi"],all:["banh mi"]},
  {q:["mi y","spaghetti","pasta"],a:["mi y","spaghetti","pasta"],all:[]},
 ];
 const t=targets.find(t=>t.q.some(word=>has(q,word)));
 if(!t)return true;
 return t.a.some(word=>has(a,word))||(t.all.length>0&&t.all.every(word=>has(a,word))&&(!t.method||t.method.some(word=>has(a,word))));
}

export function wantsFoodAdvice(question) {
 const n=plain(question);
 return /(?:^| )(?:cong thuc|thuc don|goi y mon|an gi|an mon|mon an|cach (?:nau|lam|che bien|chien|ran|hap|nuong|uop|xao|luoc|kho|bao quan)|nguyen lieu|nau|che bien|khau vi|mon (?:chay|man)|thay the|noi chien|bua (?:sang|trua|toi|an)|khau phan|an kieng)(?: |$)/.test(n);
}
