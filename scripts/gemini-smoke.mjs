// Only a static synthetic prompt; never opens any database or sends real pantry.
import {getConfig} from "../server/config.mjs";
import {generateChatAnswer,geminiEnabled,providerStatusLabel} from "../server/ai-chat.mjs";
const config=getConfig();
if(!geminiEnabled(config)){console.error("Chưa bật GEMINI_TEST_MODE=1 trên loopback hoặc chưa có GEMINI_API_KEY.");process.exit(1);}
try {
 const answer=await generateChatAnswer(config,{
  question:"Dùng dữ liệu giả lập sau, giải thích vì sao món gà hấp phù hợp cho 2 phần.",
  context:{snapshot_date:"2026-12-28",goal:"taste",servings:2,dietary_group_rules:["fish","spicy"],recipes:[{name:"Gà hấp rau củ",availability:"covered",ingredients:[{food_name:"Thịt gà",required:200,unit_symbol:"g"},{food_name:"Cà rốt",required:100,unit_symbol:"g"}]}],inventory:[],omitted:{}},
 });
 console.log("Gemini API: kết nối thành công (dữ liệu giả lập, không dùng CSDL).");
 console.log(answer);
} catch(e){console.error(providerStatusLabel(e.providerStatus??"provider_unavailable"));process.exitCode=1;}
