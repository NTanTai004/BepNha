import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { imageFor } from "../src/api.ts";
test("V14: all 18 starter foods have a valid local illustrative WebP, no unrelated fallback for custom food",async()=>{
  const foods=["Gạo trắng","Thịt gà","Thịt heo","Cá","Cà rốt","Cà chua","Rau cải","Hành lá","Hành tây","Tỏi","Trứng gà","Sữa tươi","Dầu ăn","Muối","Nước mắm","Đường","Nước","Chuối"];
  const names=foods.map(imageFor);
  assert.equal(new Set(names).size,18);
  for(const name of names){
    assert.ok(name);
    const b=await readFile(new URL("../public/foods/"+name+".webp",import.meta.url));
    assert.equal(b.toString("ascii",0,4),"RIFF");assert.equal(b.toString("ascii",8,12),"WEBP");
  }
  assert.equal(imageFor("Cá hồi sốt"),null);assert.equal(imageFor("constructor"),null);
  for(const name of ["Cơm gà rau củ","Canh rau củ","Trứng sốt cà chua"])assert.ok(imageFor(name));
});
