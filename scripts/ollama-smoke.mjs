// One fixed synthetic prompt. Never reads the app database.
import {getConfig} from "../server/config.mjs";
import {generateOllamaAnswer,ollamaRuntimeStatus,providerStatusLabel} from "../server/ai-chat.mjs";
const cfg=getConfig();
try{
  if(ollamaRuntimeStatus(cfg)!=="ready")throw Object.assign(Error("Local AI configuration"),{providerStatus:ollamaRuntimeStatus(cfg)});
  const answer=await generateOllamaAnswer(cfg,{
    question:"Cho tôi một cách chế biến đơn giản bằng gạo và cà rốt trong kho giả lập.",
    context:{servings:2,goal:"taste",inventory:[{food_name:"Gạo trắng",quantity:250,unit_symbol:"g"},{food_name:"Cà rốt",quantity:100,unit_symbol:"g"}],recipes:[],omitted:{}}
  });
  console.log("Ollama: sinh văn bản cục bộ thành công (dữ liệu giả lập, không dùng CSDL).");
  console.log(answer);
}catch(e){console.error(providerStatusLabel(e.providerStatus??"ollama_unavailable"));process.exitCode=1;}
