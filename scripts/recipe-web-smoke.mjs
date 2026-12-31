// Public educational smoke only; no .env, database, users, or Ollama.
import { planRecipeSearch, searchWebRecipes } from "../server/recipe-web.mjs";
try {
 const plan=planRecipeSearch("Tìm phở bò trên Internet");
 const {recipes}=await searchWebRecipes({host:"127.0.0.1",recipeWebEnabled:true},plan);
 if(!recipes.length)throw Error("Không có kết quả công thức từ nguồn.");
 console.log("TheMealDB: tìm công thức Internet thành công, không dùng CSDL người dùng.");
 for(const r of recipes)console.log(r.title+" — "+r.source_url);
}catch(e){
 console.error("TheMealDB: chưa xác minh kết nối ("+(e.providerStatus??"web_empty")+").");
 process.exitCode=1;
}
