// Test process only, never imported by production server. Intercepts exactly
// one synthetic hostname at the DNS + pinned HTTPS transport boundary; actual
// URL validation, metadata parser, catalog matching and HTTP route still run.
import {createRequire,syncBuiltinESMExports} from "node:module";
import {EventEmitter} from "node:events";
const require=createRequire(import.meta.url);
const dns=require("node:dns/promises"),https=require("node:https");
const originalLookup=dns.lookup,originalRequest=https.request;
const host="recipe-fixture.example.com",address="8.8.8.8";
export const recipeFixtureUrl="https://"+host+"/known";
export const recipeFixtureMissingUrl="https://"+host+"/missing";
export const recipeFixtureNoMetadataUrl="https://"+host+"/no-metadata";
export const recipeFixtureRedirectUrl="https://"+host+"/unsafe-redirect";
export const recipeFixture={
  "@context":"https://schema.org","@type":"Recipe",
  name:"Cơm trứng QA URL",recipeYield:"2 servings",cookTime:"PT20M",
  recipeIngredient:["200 g Gạo trắng","2 quả Trứng gà","Cà rốt tùy ý"],
  recipeInstructions:[{"@type":"HowToStep",text:"Nấu cơm."},{"@type":"HowToStep",text:"Luộc trứng."}]
};
export const recipeFixtureHtml=(recipe=recipeFixture)=>'<html><script type="application/ld+json">'+JSON.stringify({"@graph":[recipe]})+'</script></html>';
dns.lookup=async function(h,options){
  if(h!==host)return originalLookup.apply(this,arguments);
  if(options?.all&&options.family===4)return [{address,family:4}];
  throw Error("Fixture expected public IPv4 DNS resolution");
};
https.request=function(url,opts,callback){
  if(!(url instanceof URL)||url.hostname!==host)return originalRequest.apply(this,arguments);
  const req=new EventEmitter();
  req.end=()=>{
    queueMicrotask(()=>{
      try{
        if(url.protocol!=="https:"||url.search||url.hash||opts.method!=="GET"||opts.family!==4)
          throw Error("Fixture expected sanitized pinned HTTPS GET");
        opts.lookup(host,{all:false},(err,ip,family)=>{
          if(err||ip!==address||family!==4)throw Error("Fixture DNS pin mismatch");
        });
        const response=new EventEmitter();
        let destroyed=false;
        response.statusCode=200;
        response.headers={"content-type":"text/html; charset=utf-8"};
        response.destroy=(error)=>{destroyed=true;if(error)queueMicrotask(()=>response.emit("error",error));};
        if(url.pathname==="/unsafe-redirect"){response.statusCode=302;response.headers.location="https://127.0.0.1/";}
        callback(response);
        if(!destroyed){
          const data=url.pathname==="/known"?recipeFixtureHtml():
            url.pathname==="/missing"?recipeFixtureHtml({...recipeFixture,recipeYield:undefined,cookTime:undefined}):
            "<html>No structured recipe</html>";
          response.emit("data",Buffer.from(data));response.emit("end");
        }
      }catch(e){req.emit("error",e)}
    });
  };
  return req;
};
syncBuiltinESMExports();
