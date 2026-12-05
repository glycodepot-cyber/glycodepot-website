import "server-only";
import { getDb, isDatabaseConfigured } from "@/lib/db";
import { loadDatabaseCatalog } from "./database";
import { applyPricePolicy } from "./price-policy";
import { mockCategories, mockProducts } from "./mock";
import type { Category, ListQuery, PaginatedResult, Product } from "./types";
import prebakedCatalogJson from "@/lib/data/catalog.json";
import imageOverridesJson from "@/lib/data/product-image-overrides.json";
import { fetchFullCatalog, fetchCatalogPage, BYSON_CONFIGURED } from "@/lib/api/bysonhub";
import { buildCategories, productFromByson } from "@/lib/api/bysonhub-map";
import { categoryGroups } from "@/lib/content/category-groups";
import { tagSlug } from "@/lib/seo/legacy-map";
import { customerAttributes } from "@/lib/seo/product-text";
export const PLACEHOLDER_IMAGE_SRC="/Glycodepot_Logo.jpeg";
type CatalogShape={products:Product[];categories:Category[]};
const prebake=(prebakedCatalogJson as CatalogShape|undefined)?.products?.length?prebakedCatalogJson as CatalogShape:null;
type ImageOverride={productId:string;src:string;alt:string};
const imageOverrides=new Map(((imageOverridesJson as ImageOverride[]|undefined)??[]).map(o=>[o.productId,o]));
function guard(p:Product):Product{
// A few feed images point at storage that no longer serves them. Those products
// have a copy in public/, which outranks both the dead URL and the logo.
const fix=imageOverrides.get(p.id);if(fix)return{...p,images:[{src:fix.src,alt:fix.alt}]};
return{...p,images:p.images.map(i=>i.src.includes(".supabase.co/storage/")?{...i,src:PLACEHOLDER_IMAGE_SRC}:i)}}
async function additions():Promise<Product[]>{if(!isDatabaseConfigured())return[];try{const sql=getDb();const rows=await sql`SELECT id,slug,sku,name,short_description,description,primary_category_id,attributes,tags,updated_at FROM products WHERE is_active=true AND id LIKE 'gd_%' ORDER BY name`;if(!rows.length)return[];const ids=rows.map(r=>String(r.id));const[links,imageRows]=await Promise.all([sql`SELECT product_id,category_id FROM product_categories WHERE product_id=ANY(${ids})`,sql`SELECT product_id,src,alt FROM product_images WHERE product_id=ANY(${ids}) ORDER BY product_id,position`]);const map=new Map<string,string[]>();for(const r of links){const a=map.get(String(r.product_id))??[];a.push(String(r.category_id));map.set(String(r.product_id),a)}
// Admin-created products have to carry their own images: the logo used to be
// hard-coded here, which replaced the photos attached in /admin/products (and
// any written by scripts/import-glyconovo-content.mjs) with a placeholder.
const photos=new Map<string,Array<{src:string;alt:string}>>();for(const r of imageRows){const a=photos.get(String(r.product_id))??[];a.push({src:String(r.src),alt:String(r.alt)});photos.set(String(r.product_id),a)}
return rows.map(r=>({id:String(r.id),slug:String(r.slug),sku:r.sku?String(r.sku):undefined,name:String(r.name),shortDescription:r.short_description?String(r.short_description):undefined,description:r.description?String(r.description):undefined,categories:map.get(String(r.id))??(r.primary_category_id?[String(r.primary_category_id)]:[]),primaryCategoryId:r.primary_category_id?String(r.primary_category_id):undefined,images:photos.get(String(r.id))?.length?photos.get(String(r.id))!: [{src:PLACEHOLDER_IMAGE_SRC,alt:String(r.name)}],variants:[],price:null,isRfq:true,tags:(r.tags as string[])??[],updatedAt:String(r.updated_at),attributes:customerAttributes(r.attributes as Record<string,string>)}));}catch(e){console.error("Admin product catalog lookup failed",e);return[]}}
async function raw():Promise<CatalogShape>{if(isDatabaseConfigured()){try{const d=await loadDatabaseCatalog();if(d.products.length)return d}catch(e){console.error("Database catalog unavailable",e)}}if(prebake)return prebake;if(BYSON_CONFIGURED){try{const items=await fetchFullCatalog();if(items.length)return{products:items.map(productFromByson),categories:buildCategories(items)}}catch(e){console.error("Live catalog unavailable",e)}}return{products:mockProducts,categories:mockCategories}}
async function load():Promise<CatalogShape>{const base=await raw(),extra=await additions(),known=new Set(base.products.map(p=>p.id));
// The catalogue read is memoised for a few minutes, so a product created in the
// admin since then is only in `additions`. Everything the memo has seen comes
// from the same table in full (images, SEO fields, prices, variants), and that
// row must win: preferring the trimmed `additions` row is what showed the
// GlycoDepot logo on listings that had real photos attached.
return{categories:base.categories,products:[...base.products,...extra.filter(p=>!known.has(p.id))].map(guard).map(applyPricePolicy)}}
async function categories():Promise<Category[]>{if(isDatabaseConfigured()){try{return(await loadDatabaseCatalog()).categories}catch(e){console.error("Database categories unavailable",e)}}if(prebake)return prebake.categories;if(!BYSON_CONFIGURED)return mockCategories;try{return buildCategories((await fetchCatalogPage({page:1,limit:200})).products)}catch{return mockCategories}}
export async function listCategories():Promise<Category[]>{return categories()}
export async function getCategoryBySlug(slug:string):Promise<Category|null>{return(await categories()).find(c=>c.slug===slug)??null}
export async function listProducts(query:ListQuery={}):Promise<PaginatedResult<Product>>{const {products,categories}=await load();let items=products;if(query.categorySlug){const c=categories.find(x=>x.slug===query.categorySlug);items=c?items.filter(p=>p.categories.includes(c.id)):[]}else if(query.groupSlug){const g=categoryGroups.find(x=>x.slug===query.groupSlug),ids=new Set(categories.filter(c=>g?.categorySlugs.includes(c.slug)).map(c=>c.id));items=g?items.filter(p=>p.categories.some(id=>ids.has(id))):[]}if(query.tagSlug)items=items.filter(p=>p.tags?.some(t=>tagSlug(t)===query.tagSlug));if(query.search){const q=query.search.toLowerCase();items=items.filter(p=>p.name.toLowerCase().includes(q)||p.shortDescription?.toLowerCase().includes(q)||Object.values(p.attributes??{}).join(" ").toLowerCase().includes(q))}if(query.sort==="price-asc")items=[...items].sort((a,b)=>(a.price?.amount??Infinity)-(b.price?.amount??Infinity));else if(query.sort==="price-desc")items=[...items].sort((a,b)=>(b.price?.amount??-1)-(a.price?.amount??-1));else items=[...items].sort((a,b)=>Number(a.price===null)-Number(b.price===null));const page=query.page??1,pageSize=query.pageSize??12,start=(page-1)*pageSize;return{items:items.slice(start,start+pageSize),page,pageSize,totalItems:items.length,totalPages:Math.max(1,Math.ceil(items.length/pageSize))}}
export async function getProductBySlug(slug:string):Promise<Product|null>{return(await load()).products.find(p=>p.slug===slug)??null}
export async function getProductByFeedId(feedId:string):Promise<Product|null>{const id=feedId.trim().toLowerCase();if(!id)return null;return(await load()).products.find(p=>p.sku?.toLowerCase()===id||p.id.toLowerCase()===id)??null}
export async function listRelatedProducts(product:Product,limit=4):Promise<Product[]>{return(await load()).products.filter(p=>p.id!==product.id&&p.categories.some(c=>product.categories.includes(c))).slice(0,limit)}
