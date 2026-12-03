import "server-only";
import crypto from "node:crypto";
import { getDb } from "@/lib/db";
import { listAdminCategories } from "@/lib/admin/catalog";
import { invalidateDatabaseCatalog } from "@/lib/cart/database";
import { ensureVendorSchema } from "@/lib/vendors/schema";
import { listVendors } from "@/lib/vendors/store";
export type NewProductInput={name:string;sku:string;supplierSku?:string;categoryId:string;shortDescription?:string;description?:string;unit?:string;vendor?:string;tags?:string[];isActive?:boolean;packSizes?:string[];vendorId?:string|null};
export async function createProductsFromImport(inputs:NewProductInput[]){if(!inputs.length)return{created:0,skipped:0,ids:[] as string[]};const categories=await listAdminCategories(),categoryIds=new Set(categories.map(c=>String(c.id))),localSkus=new Set<string>();for(const input of inputs){const key=input.sku.trim().toLowerCase();if(!key||localSkus.has(key))throw new Error(`Duplicate or missing SKU: ${input.sku}`);localSkus.add(key);if(!categoryIds.has(input.categoryId))throw new Error("Choose an existing GlycoDepot category.")}await ensureVendorSchema();const vendorLabels=new Map((await listVendors()).map(v=>[v.id,v.legal_name??v.name]));const sql=getDb(),rows=inputs.map(input=>{const name=input.name.trim(),sku=input.sku.trim(),slugBase=name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"product",id=`gd_${crypto.randomUUID().replace(/-/g,"")}`;return{id,slug:`${slugBase}-${id.slice(-8)}`,sku,name,shortDescription:input.shortDescription?.trim()||null,description:input.description?.trim()||null,categoryId:input.categoryId,unit:input.unit?.trim()||null,vendor:input.vendor?.trim()||(input.vendorId?vendorLabels.get(input.vendorId)??null:null),vendorId:input.vendorId&&input.vendorId!=="admin"?input.vendorId:null,tags:input.tags??[],active:Boolean(input.isActive),attributes:JSON.stringify({SKU:sku,...(input.supplierSku?{"Supplier catalog number":input.supplierSku.trim()}:{}),...(input.packSizes?.length?{"Supplier-listed pack sizes":input.packSizes.join("; ")}:{}),"Stock status":"Unverified — confirm with supplier"})}});const ids:string[]=[];let skipped=0;for(const row of rows){
    // products.sku carries no unique constraint in the schema (0001 declares a
    // plain `sku text`), so `ON CONFLICT (sku)` can never match and Postgres
    // rejects the statement with 42P10. Look the SKU up instead, and keep the
    // unique violation as a fallback for a database that does have the index.
    const existing=await sql`SELECT id FROM products WHERE sku = ${row.sku} LIMIT 1`;
    if(existing.length){skipped++;continue}
    let inserted:unknown[]=[];
    try{inserted=await sql`INSERT INTO products (id,slug,sku,name,short_description,description,primary_category_id,unit,price_cents,compare_at_price_cents,stock_quantity,is_rfq,is_active,vendor,vendor_id,tags,attributes) VALUES (${row.id},${row.slug},${row.sku},${row.name},${row.shortDescription},${row.description},${row.categoryId},${row.unit},NULL,NULL,0,true,${row.active},${row.vendor},${row.vendorId},${row.tags},${row.attributes}::jsonb) RETURNING id`}
    catch(error){if((error as {code?:string}).code==="23505"){skipped++;continue}throw error}
    if(!inserted.length){skipped++;continue}
    await sql`INSERT INTO product_categories (product_id,category_id) SELECT ${row.id},${row.categoryId} WHERE NOT EXISTS (SELECT 1 FROM product_categories WHERE product_id = ${row.id} AND category_id = ${row.categoryId})`;
    await sql`INSERT INTO product_images (product_id,src,alt,position) SELECT ${row.id},'/Glycodepot_Logo.jpeg',${row.name},0 WHERE NOT EXISTS (SELECT 1 FROM product_images WHERE product_id = ${row.id} AND src = '/Glycodepot_Logo.jpeg')`;
    ids.push(row.id)
  }
  if(ids.length)invalidateDatabaseCatalog();return{created:ids.length,skipped,ids}}
