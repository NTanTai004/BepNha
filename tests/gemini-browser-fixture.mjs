// Test-process-only fetch stub for Chromium E2E. Never uses a real API key or sends data.
const realFetch=globalThis.fetch;
globalThis.fetch=async(input,options)=>{
  const u=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url);
  if(u.hostname==="generativelanguage.googleapis.com"){
    if(options?.headers?.["x-goog-api-key"]!=="fixture-browser-only-not-a-real-key")throw Error("Unexpected fixture key");
    const p=JSON.parse(options.body);
    if(!p.contents?.at(-1)?.parts?.[1]?.text)throw Error("Missing question");
    const question=p.contents.at(-1).parts[1].text;
    await new Promise(r=>setTimeout(r,750));
    if(question.includes("quota thử"))return new Response("",{status:429});
    return new Response(JSON.stringify({candidates:[{finishReason:"STOP",content:{parts:[{text:"**Gợi ý cho căn bếp**\n\n- Canh rau củ ấm áp.\n- Kiểm tra lượng nguyên liệu trước khi nấu.\n\n<em>Văn bản thử nghiệm</em>"}]}}]}),{headers:{"Content-Type":"application/json"}});
  }
  return realFetch(input,options);
};
