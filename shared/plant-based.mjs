// Conversational, turn-only cooking preference. This is not a stored dietary
// profile, nutrition classification, or guarantee of ingredient composition.
import { normalized } from "./dietary.mjs";
const plain = x => normalized(x).normalize("NFD").replace(/\p{M}/gu,"").replace(/đ/g,"d");
const has = (s,p) => (" "+s+" ").includes(" "+p+" ");
const plantPhrases = ["nấm đùi gà","nấm hải sản","sữa đậu nành","sữa hạt","sữa yến mạch","sữa gạo","sữa dừa","sữa hạnh nhân","bơ thực vật","quả bơ","trái bơ","đậu gà","nước mắm chay","dầu hào chay","mắm chay","thịt chay","cá chay","chả chay","trứng chay","vegan butter","plant based milk","vegan fish sauce"];
const animal = ["thịt","gà","heo","lợn","bò","vịt","ngan","cừu","dê","chim","cá","tôm","cua","ghẹ","mực","bạch tuộc","sò","ốc","nghêu","ngao","hàu","hến","hải sản","trứng","sữa","phô mai","bơ","bơ sữa","bơ động vật","bơ lạt","kem sữa","mật ong","mỡ","xương","nước mắm","dầu hào","mắm tôm","mắm ruốc","nước dùng gà","nước dùng bò","hạt nêm thịt","gelatin","fish","meat","chicken","beef","pork","shrimp","egg","eggs","milk","cheese","honey","bacon","butter","seafood"];
const plantWords = ["gạo","rau","cải","cà rốt","cà chua","cà tím","khoai","bắp","ngô","đậu","đỗ","nấm","bí","mướp","bầu","dưa","su su","củ cải","củ sen","củ dền","cần","bông cải","xà lách","hành","tỏi","gừng","sả","nghệ","ớt","tiêu","chuối","táo","cam","quýt","chanh","xoài","dứa","thơm","đu đủ","dừa","lạc","đậu phộng","mè","vừng","hạt điều","hạt chia","hạt bí","yến mạch","lúa mì","bột mì","bột gạo","bún","miến","phở khô","mì gạo","đậu hũ","đậu phụ","rong biển","ngũ cốc","quinoa","tofu","rice","carrot","tomato","vegetable","mushroom","oats","lentil","beans"];
const plainStaples = new Set(["nước","nước lọc","muối","đường","dầu ăn","dầu thực vật","dầu đậu nành","dầu ô liu","dầu mè","dầu dừa","giấm","bột ngọt","nước tương","xì dầu","tương đậu","nước cốt dừa","water","salt","sugar","olive oil","soy sauce"]);
const ambiguous = ["sốt","gia vị","chế biến sẵn","hạt nêm","bột nêm","gia vị hỗn hợp","gia vị tổng hợp","nước sốt","nước chấm","nước dùng","nước lèo","sốt chế biến sẵn","xúc xích","chả","bánh","mì ăn liền","đồ hộp","lẩu","nước mắm","mắm","dầu hào"];
export function wantsPlantBased(question) {
 const n=plain(question);
 if(/(?:^| )(?:khong|khong muon|khong can) (?:an chay|mon chay|thuan chay|do chay|vegan|vegetarian)(?: |$)/.test(n))return false;
 return /(?:^| )(?:an chay|mon chay|thuc pham chay|do chay|cong thuc chay|thuc don chay|thuan chay|nau chay|bua chay|vegan|vegetarian)(?: |$)/.test(n);
}
export function containsAnimalFood(text) {
 let signal=" "+normalized(text)+" ";
 for(const p of plantPhrases) signal=signal.split(" "+p+" ").join(" ");
 return animal.some(p=>has(signal,p));
}
export function clearPlantIngredient(value) {
 const n=normalized(value);
 if(!n||containsAnimalFood(n))return false;
 // Explicit plant alternatives still need the label checked by the user;
 // processed mixed dishes are not assumed plant-only from their name.
 if(plantPhrases.includes(n))return true;
 if(ambiguous.some(p=>has(n,p)))return false;
 return plainStaples.has(n)||plantWords.some(p=>n===p||n.startsWith(p+" "));
}
export function clearPlantRecipe(recipe,ingredients,steps=[]) {
 return ingredients.length>0&&ingredients.every(i=>clearPlantIngredient(i.food_name??i.name))&&
   [recipe.name,...steps.map(s=>s.instruction??s)].every(x=>!containsAnimalFood(x));
}
