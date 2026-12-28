import { inflateSync } from "node:zlib";
import { z } from "zod";
import { HttpError } from "./validation.mjs";

export const MAX_FOOD_IMAGE_BYTES = 256 * 1024;
const MAX_SIDE = 512;
const PNG = Buffer.from([137,80,78,71,13,10,26,10]);
export const foodImageSchema = z.object({
  mime_type: z.literal("image/png"),
  data: z.string().min(1).max(Math.ceil(MAX_FOOD_IMAGE_BYTES / 3) * 4),
}).strict();
const crcTable = Uint32Array.from({length:256},(_,i)=>{
  let n=i; for(let j=0;j<8;j++) n=n&1?0xedb88320^(n>>>1):n>>>1; return n>>>0;
});
const crc32 = bytes => {
  let n=0xffffffff; for(const b of bytes)n=crcTable[(n^b)&255]^(n>>>8); return (n^0xffffffff)>>>0;
};
function invalid() {
  return new HttpError(422,"Ảnh không hợp lệ. Chọn ảnh PNG đã thu nhỏ (tối đa 256 KB).","INVALID_FOOD_IMAGE");
}
// Verify actual PNG chunk CRCs, dimensions, allowed format, zlib stream and
// decoded scanline structure. Only the simple RGB/RGBA canvas PNG format is
// accepted. No SVG, URLs, metadata chunks or arbitrary binary attachments.
export function decodeFoodImage(image) {
  if (!image || image.mime_type !== "image/png" || typeof image.data !== "string" ||
      image.data.length > Math.ceil(MAX_FOOD_IMAGE_BYTES/3)*4 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(image.data))
    throw invalid();
  const bytes=Buffer.from(image.data,"base64");
  if (bytes.toString("base64") !== image.data || bytes.length>MAX_FOOD_IMAGE_BYTES || bytes.length<45 || !bytes.subarray(0,8).equals(PNG))throw invalid();
  let i=8,width=0,height=0,channels=0,ended=false,sawIDAT=false,afterIDAT=false;
  const parts=[];
  while(i+12<=bytes.length) {
    const len=bytes.readUInt32BE(i);
    if(len>MAX_FOOD_IMAGE_BYTES || i+12+len>bytes.length)throw invalid();
    const name=bytes.toString("ascii",i+4,i+8),data=bytes.subarray(i+8,i+8+len);
    if(crc32(bytes.subarray(i+4,i+8+len)) !== bytes.readUInt32BE(i+8+len))throw invalid();
    if(i===8 && name!=="IHDR")throw invalid();
    if(name==="IHDR") {
      if(i!==8||len!==13)throw invalid();
      width=data.readUInt32BE(0);height=data.readUInt32BE(4);channels=data[9]===2?3:data[9]===6?4:0;
      if(!width||!height||width>MAX_SIDE||height>MAX_SIDE||data[8]!==8||!channels||data[10]||data[11]||data[12])throw invalid();
    } else if(name==="IDAT") {
      if(!width||afterIDAT)throw invalid();sawIDAT=true;parts.push(data);
    } else if(name==="IEND") {
      if(!sawIDAT||len!==0||i+12!==bytes.length)throw invalid();ended=true;break;
    } else {
      // Canvas implementations may emit these fixed-size color declarations.
      if(!({sRGB:1,gAMA:4,cHRM:32,pHYs:9}[name]===len))throw invalid();
      if(sawIDAT)afterIDAT=true;
    }
    i+=12+len;
  }
  if(!ended)throw invalid();
  const stride=width*channels+1,expected=height*stride;
  try {
    const packed=Buffer.concat(parts);
    const out=inflateSync(packed,{maxOutputLength:expected,info:true});
    if(out.buffer.length!==expected||out.engine.bytesWritten!==packed.length)throw invalid();
    for(let pos=0;pos<expected;pos+=stride) if(out.buffer[pos]>4)throw invalid();
  }catch{throw invalid();}
  return bytes;
}
