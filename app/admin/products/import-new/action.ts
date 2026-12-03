"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/admin/auth";
import { listAdminCategories } from "@/lib/admin/catalog";
import { createProductsFromImport } from "@/lib/admin/product-creation";
function csvRows(text:string){const out:string[][]=[];let row:string[]=[],field="",quote=false;for(let i=0;i<text.length;i++){const c=text[i];if(quote){if(c==='"'&&text[i+1]==='"'){field+='"';i++}else if(c==='"')quote=false;else field+=c}else if(c==='"')quote=true;else if(c===","){row.push(field);field=""}else if(c==="\r"||c==="\n"){if(c==="\r"&&text[i+1]==="\n")i++;row.push(field);if(row.some(x=>x.trim()))out.push(row);row=[];field=""}else field+=c}row.push(field);if(row.some(x=>x.trim()))out.push(row);if(quote)throw Error("Unclosed quoted CSV value");return out}
async function runImport(form:FormData){await requireStaff();if(form.get("confirmImport")!=="on")throw Error("Confirm the import first.");const file=form.get("file");if(!(file instanceof File)||!file.name.toLowerCase().endsWith(".csv")||file.size>5000000)redirect("/admin/products/import-new?error=Choose+a+CSV+under+5MB");const records=csvRows(await file.text()),headers=records.shift()?.map(x=>x.trim().replace(/^\uFEFF/,"").toLowerCase())??[];for(const h of ["product_name","glycodepot_catalog_number","glycodepot_category"])if(!headers.includes(h))redirect("/admin/products/import-new?error=Required+columns+missing");if(!records.length||records.length>100)redirect("/admin/products/import-new?error=Choose+1%E2%80%93100+rows");const categories=await listAdminCategories(),byName=new Map(categories.map(c=>[String(c.name).trim().toLowerCase(),String(c.id)])),seen=new Set<string>();const items=records.map((cells,i)=>{const row=Object.fromEntries(headers.map((h,j)=>[h,cells[j]??""])),name=String(row.product_name??"").trim(),sku=String(row.glycodepot_catalog_number??"").trim(),categoryId=byName.get(String(row.glycodepot_category??"").trim().toLowerCase());if(!/^GDA-30-SUP-\d{3}$/.test(sku))throw Error(`Invalid GlycoDepot SKU on row ${i+2}`);if(seen.has(sku.toLowerCase()))throw Error(`Duplicate SKU ${sku}`);seen.add(sku.toLowerCase());if(!name||!categoryId)throw Error(`Row ${i+2} needs a product name and existing category`);const packs=String(row.supplier_listed_pack_sizes??"").split(/[;|]/).map(s=>s.trim()).filter(Boolean);return{name,sku,categoryId,supplierSku:String(row.supplier_catalog_number??"").trim(),packSizes:packs,unit:packs.join("; "),vendor:String(row.supplier??"GlycoNovo Technologies Co., Ltd.").trim(),tags:["GlycoNovo","supplier-catalog"],isActive:true,vendorId:String(form.get("vendorId")??"admin"),shortDescription:`${name}. Quote required; confirm current availability and lot documentation.`,description:`${name}. Request a quote to confirm the supplier-listed pack options, current availability, supplied form and lot-specific documentation before ordering.`}});const result=await createProductsFromImport(items);revalidatePath("/products");revalidatePath("/admin/products");redirect(`/admin/products/import-new?created=${result.created}&skipped=${result.skipped}`)}

export async function importNewProducts(form:FormData){
  try{
    await runImport(form);
  }catch(error){
    // redirect() signals navigation by throwing; let that through untouched.
    const digest = (error as {digest?:unknown} | null)?.digest;
    if(typeof digest==="string"&&digest.startsWith("NEXT_REDIRECT"))throw error;
    const message = error instanceof Error ? error.message : "Import failed";
    redirect(`/admin/products/import-new?error=${encodeURIComponent(message)}`);
  }
}
