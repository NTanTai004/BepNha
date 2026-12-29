// Preload only in isolated synthetic browser tests.
const original=globalThis.fetch;
globalThis.fetch=async (url,opts)=>{
  const href=String(url);
  if(href==="http://127.0.0.1:11434/api/tags"){
    return new Response(JSON.stringify({models:[{name:"qwen3:4b-instruct",model:"qwen3:4b-instruct",size:2500000000,digest:"a".repeat(64),details:{format:"gguf"}}]}));
  }
  if(href==="http://127.0.0.1:11434/api/chat"){
    const payload=JSON.parse(opts.body);
    if(payload.messages.at(-1).content.includes("QA-OLLAMA-OFFLINE"))throw Error("simulated offline");
    await new Promise(r=>setTimeout(r,350));
    if(payload.format?.properties?.ingredients){
      const text=payload.messages.at(-1).content;
      const context=JSON.parse(text.slice(text.indexOf("\n")+1));
      const food=context.catalog.find(f=>f.name==="Gạo trắng");
      if(!food)throw Error("QA model fixture rice missing");
      return new Response(JSON.stringify({model:"qwen3:4b-instruct",done:true,message:{role:"assistant",content:JSON.stringify({name:"Cơm QA bản nháp AI",cook_minutes:15,ingredients:[{food_code:food.code,unit_symbol:food.unit_symbol,quantity_base:100,optional:false}],steps:["Vo gạo.","Nấu chín gạo."]})}}));
    }

    return new Response(JSON.stringify({model:"qwen3:4b-instruct",done:true,message:{role:"assistant",content:JSON.stringify({answer:"**Gợi ý AI cục bộ thử nghiệm**\n- Nấu cơm với rau củ.\n- Kiểm tra lượng theo kho."})}}));
  }
  if(href.includes("generativelanguage.googleapis.com"))throw Error("External calls forbidden in this fixture");
  return original(url,opts);
};
