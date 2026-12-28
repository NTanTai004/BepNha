export type FoodImage = {mime_type:"image/png";data:string};
export const MAX_FOOD_IMAGE_BYTES = 256 * 1024;
const readImage = (file: File) => new Promise<HTMLImageElement>((resolve,reject)=>{
  const url=URL.createObjectURL(file);
  const image=new Image();
  image.onload=()=>{URL.revokeObjectURL(url);resolve(image);};
  image.onerror=()=>{URL.revokeObjectURL(url);reject(new Error("Không đọc được ảnh. Chọn JPG, PNG hoặc WebP."));};
  image.src=url;
});
export async function prepareFoodImage(file: File): Promise<FoodImage> {
  if(!["image/jpeg","image/png","image/webp"].includes(file.type))throw new Error("Chọn ảnh JPG, PNG hoặc WebP.");
  if(file.size>12*1024*1024)throw new Error("Chọn ảnh tối đa 12 MB.");
  const img=await readImage(file);
  if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>40_000_000)throw new Error("Ảnh quá lớn hoặc không hợp lệ.");
  const canvas=document.createElement("canvas");
  const ctx=canvas.getContext("2d",{alpha:false});
  if(!ctx)throw new Error("Thiết bị chưa hỗ trợ xử lý ảnh.");
  for(const max of [384,256,192,128]){
    const ratio=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));
    canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));
    canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
    ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    const encoded=canvas.toDataURL("image/png").split(",")[1];
    if(encoded && atob(encoded).length<=MAX_FOOD_IMAGE_BYTES)return {mime_type:"image/png",data:encoded};
  }
  throw new Error("Không thu nhỏ được ảnh. Chọn ảnh đơn giản hơn.");
}
