import { createHash, timingSafeEqual, randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { evaluateScfProduct } from "./firewall";
import { scfProductFingerprint, scfEnrichmentVariants } from "./enrichment";
import type { ScfFeedRow, ScfVariant } from "./types";

export const hashFeedToken = (token:string) => createHash("sha256").update(token).digest("hex");
export const createFeedToken = () => "scf_" + randomUUID().replace(/-/g,"");
export function verifyFeedToken(token:string, expected:string|null) {
  if (!expected || !token) return false;
  const a=Buffer.from(hashFeedToken(token)), b=Buffer.from(expected);
  return a.length===b.length && timingSafeEqual(a,b);
}
const httpsUrl = (value:string|null) => Boolean(value && /^https:\/\//i.test(value));
const shopifyNumericId = (value:string) => { const id=value.split("/").pop()??""; return /^\d+$/.test(id)?id:""; };
const cleanGtin = (value:string|null) => { const digits=(value??"").replace(/[ -]/g,""); if(!/^\d{8,14}$/.test(digits))return ""; const body=digits.slice(0,-1).split("").reverse(); const sum=body.reduce((total,digit,index)=>total+Number(digit)*(index%2===0?3:1),0); return (10-(sum%10))%10===Number(digits.slice(-1))?digits:""; };
const money = (value:unknown,currency:string|null) => {
  const n=Number(value);
  if (!Number.isFinite(n) || n<=0 || !currency) return null;
  try { const digits=new Intl.NumberFormat("en-US",{style:"currency",currency:currency.toUpperCase()}).resolvedOptions().maximumFractionDigits; return n.toFixed(digits)+" "+currency.toUpperCase(); } catch { return null; }
};
async function loadContext(integrationId:string) {
  const config=await db.scfFeedConfig.findUnique({where:{storeIntegrationId:integrationId}});
  if(!config || !config.feedEnabled) throw new Error("SCF_FEED_NOT_ENABLED");
  if(["unknown","null","n/a","my store"].includes(config.storeName.trim().toLowerCase())) throw new Error("SCF_MERCHANT_NAME_REQUIRED");
  if(!config.storeCountry || !config.targetCountries.length) throw new Error("SCF_FEED_GEO_SETTINGS_REQUIRED");
  const integration=await db.storeIntegration.findUnique({where:{id:integrationId},select:{shopDomain:true}});
  if(!integration)throw new Error("SCF_STORE_NOT_FOUND");
  const products=await db.scfProductSnapshot.findMany({where:{storeIntegrationId:integrationId},orderBy:{title:"asc"}});
  const enrichments=await db.scfEnrichedProduct.findMany({where:{storeIntegrationId:integrationId,status:"COMPLETED",approvedForFeeds:true}});
  return {config,products,integration,enriched:new Map(enrichments.map(e=>[e.productExternalId,e]))};
}
const options = (v:ScfVariant) => Object.fromEntries(v.selectedOptions.map(o=>[o.name.toLowerCase(),o.value]));

export async function buildDiscoveryRows(integrationId:string,openAiStandardUpload=false):Promise<ScfFeedRow[]> {
  const {config,products,integration,enriched}=await loadContext(integrationId);
  if(openAiStandardUpload&&config.storeCountry!=="US")throw new Error("SCF_OPENAI_STANDARD_UPLOAD_US_ONLY");
  const rows:ScfFeedRow[]=[];
  for(const p of products) {
    if(p.productStatus!=="ACTIVE" || !p.vendor || !p.productUrl || !httpsUrl(p.productUrl) || !p.price || !p.currency || (openAiStandardUpload&&p.currency!=="USD")) continue;
    const candidate=enriched.get(p.externalId);
    const fingerprint=scfProductFingerprint({userId:p.userId,storeIntegrationId:p.storeIntegrationId,externalId:p.externalId,title:p.title,description:p.description,vendor:p.vendor,productType:p.productType,variants:scfEnrichmentVariants(p.variants)});
    const e=candidate?.sourceFingerprint===fingerprint?candidate:undefined;
    const enrichmentText=e?[...e.aiUseCases,e.aiTargetPersona,e.aiProblemSolved,e.aiCompatibilityNotes,e.aiComparisonSummary].filter(Boolean).join(". "):"";
    const description=((p.description||p.title)+(enrichmentText?" "+enrichmentText:"")).slice(0,5000);
    const productNumericId=shopifyNumericId(p.externalId);if(!productNumericId)continue;
    const variants=Array.isArray(p.variants)?p.variants as unknown as ScfVariant[]:[];
    const candidates=variants.length?variants:[{id:p.externalId,title:p.title,sku:null,barcode:null,imageUrl:null,price:String(p.price),inventoryQuantity:p.inventoryQuantity,availableForSale:p.availability!=="out_of_stock",selectedOptions:[],costOfGoods:null,costCurrency:null}];
    for(const v of candidates) {
      const price=money(v.price??p.price,p.currency);if(!price)continue;
      const imageUrl=v.imageUrl??p.imageUrl;if(!imageUrl||!httpsUrl(imageUrl))continue;
      const availability=v.inventoryQuantity===null?"unknown":v.inventoryQuantity>0&&v.availableForSale?"in_stock":v.availableForSale?"unknown":"out_of_stock";
      const variantUrl=new URL(p.productUrl!);
      const variantNumericId=shopifyNumericId(v.id);if(!variantNumericId)continue;
      if(variants.length)variantUrl.searchParams.set("variant",variantNumericId);
      const gtin=cleanGtin(v.barcode);
      if(!gtin)continue;
      rows.push({
        item_id:variantNumericId,
        title:(variants.length?p.title+" - "+v.title:p.title).slice(0,150),
        description,
        url:variantUrl.toString(),
        brand:p.vendor!.slice(0,70),
        seller_name:config.storeName.slice(0,70),
        seller_url:config.sellerUrl??("https://"+integration.shopDomain),
        image_url:imageUrl,
        availability,
        price,
        target_countries:openAiStandardUpload?["US"]:config.targetCountries,
        store_country:openAiStandardUpload?"US":config.storeCountry!,
        group_id:productNumericId,
        listing_has_variations:variants.length>1,
        item_group_title:variants.length?p.title.slice(0,150):undefined,
        variant_dict:variants.length?options(v):undefined,
        size:v.selectedOptions.find(o=>o.name.toLowerCase()==="size")?.value,
        color:v.selectedOptions.find(o=>o.name.toLowerCase()==="color")?.value,
        product_category:p.productType?.slice(0,250),
        gtin,
        is_eligible_search:true,
        is_eligible_checkout:false,
      });
    }
  }
  return rows;
}

export async function buildPaidAdsRows(integrationId:string) {
  const {config,products,enriched}=await loadContext(integrationId);
  const rows=[];
  for(const p of products) {
    if(p.productStatus!=="ACTIVE"||!p.vendor||!p.productUrl||!httpsUrl(p.productUrl))continue;
    const candidate=enriched.get(p.externalId);
    const fingerprint=scfProductFingerprint({userId:p.userId,storeIntegrationId:p.storeIntegrationId,externalId:p.externalId,title:p.title,description:p.description,vendor:p.vendor,productType:p.productType,variants:scfEnrichmentVariants(p.variants)});
    const e=candidate?.sourceFingerprint===fingerprint?candidate:undefined;
    const decision=evaluateScfProduct(p,config,e?.status==="COMPLETED");
    if(!decision.eligible)continue;
    const productNumericId=shopifyNumericId(p.externalId);if(!productNumericId)continue;
    const variants=Array.isArray(p.variants)?p.variants as unknown as ScfVariant[]:[];
    const candidates=variants.length?variants:[{id:p.externalId,title:p.title,sku:null,barcode:null,imageUrl:null,price:String(p.price??""),inventoryQuantity:p.inventoryQuantity,availableForSale:true,selectedOptions:[],costOfGoods:null,costCurrency:null}];
    for(const v of candidates) {
      if(v.inventoryQuantity===null||v.inventoryQuantity<=0||!v.availableForSale)continue;
      const price=money(v.price??p.price,p.currency);
      const imageUrl=v.imageUrl??p.imageUrl;
      if(!price||!imageUrl||!httpsUrl(imageUrl))continue;
      const variantUrl=new URL(p.productUrl!);
      const variantNumericId=shopifyNumericId(v.id);if(!variantNumericId)continue;
      if(variants.length)variantUrl.searchParams.set("variant",variantNumericId);
      const optionMap=Object.fromEntries(v.selectedOptions.map(o=>[o.name.toLowerCase(),o.value]));
      const barcode=cleanGtin(v.barcode);
      if(!barcode)continue;
      rows.push({
        id:variantNumericId,
        title:(variants.length?p.title+" - "+v.title:p.title).slice(0,150),
        description:(p.description||p.title).slice(0,5000),
        url:variantUrl.toString(),
        image_url:imageUrl,
        price,
        availability:"in_stock",
        brand:p.vendor.slice(0,70),
        item_group_id:productNumericId,
        product_type:p.productType??"",
        gtin:barcode,
        size:optionMap.size??"",
        color:optionMap.color??"",
        custom_labels:decision.labels,
        custom_label_0:decision.labels[0]??"",
        custom_label_1:decision.labels[1]??"",
        custom_label_2:decision.labels[2]??"",
        custom_label_3:decision.labels[3]??"",
        custom_label_4:decision.labels[4]??"",
        margin_percent:decision.marginPercent,
      });
    }
  }
  return rows;
}
export async function toGoogleShoppingXml(integrationId:string) {
  const {config,integration}=await loadContext(integrationId);
  const rows=await buildPaidAdsRows(integrationId);
  const esc=(v:unknown)=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
  const item=(r:typeof rows[number])=>{
    const labels=[r.custom_label_0,r.custom_label_1,r.custom_label_2,r.custom_label_3,r.custom_label_4]
      .map((value,index)=>value?"<g:custom_label_"+index+">"+esc(value)+"</g:custom_label_"+index+">":"").join("");
    return "<item><g:id>"+esc(r.id)+"</g:id><g:item_group_id>"+esc(r.item_group_id)+"</g:item_group_id><g:title>"+esc(r.title)+"</g:title><g:description>"+esc(r.description)+"</g:description><g:link>"+esc(r.url)+"</g:link><g:image_link>"+esc(r.image_url)+"</g:image_link><g:availability>"+r.availability+"</g:availability><g:price>"+esc(r.price)+"</g:price><g:brand>"+esc(r.brand)+"</g:brand>"+(r.gtin?"<g:gtin>"+esc(r.gtin)+"</g:gtin>":"")+(r.product_type?"<g:product_type>"+esc(r.product_type)+"</g:product_type>":"")+(r.size?"<g:size>"+esc(r.size)+"</g:size>":"")+(r.color?"<g:color>"+esc(r.color)+"</g:color>":"")+labels+"</item>";
  };
  const home=config.sellerUrl??("https://"+integration.shopDomain);
  return '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>'+esc(config.storeName)+'</title><link>'+esc(home)+'</link><description>Products approved by the PageFixerAI profit and inventory firewall.</description>'+rows.map(item).join("")+'</channel></rss>';
}
export async function getDiscoveryKit(integrationId:string, token:string) {
  const {config,products}=await loadContext(integrationId);
  const urls=products.filter(p=>p.productStatus==="ACTIVE").map(p=>p.productUrl).filter((v):v is string=>Boolean(v&&httpsUrl(v)));
  return {
    llmsTxt: [
      "# "+config.storeName,
      "",
      "Product catalog for "+config.storeName+".",
      "",
      "## Product pages",
      ...urls.slice(0,500).map(url=>"- "+url),
      "",
      "## Machine-readable catalog",
      "- JSON: /api/scf/feeds/"+integrationId+"/ai-catalog.json?token="+encodeURIComponent(token),
      "- JSONL: /api/scf/feeds/"+integrationId+"/ai-catalog.jsonl?token="+encodeURIComponent(token),
      "- XML: /api/scf/feeds/"+integrationId+"/ai-catalog.xml?token="+encodeURIComponent(token),
      "",
      "Always verify current price and availability on the product page."
    ].join("\n"),
    robotsGuidance:"Allow verified search and user-directed retrieval crawlers to access public product pages and product images. Do not block CSS, JavaScript, images, or product URLs required to render product details. Review each crawler's current published user-agent and policy before changing robots.txt.",
    productPageChecklist:["Render Product and Offer JSON-LD in the initial HTML for each product page.","Keep name, image, price, currency and availability synchronized with the visible page.","Use canonical, publicly accessible product URLs and image URLs.","Expose product pages in the XML sitemap and avoid login walls on public product information.","Keep merchant shipping, return and contact policies visible and accurate."],
    llmsTxtUrl:"/api/scf/discovery/"+integrationId+"/llms.txt",
  };
}
export function toXml(rows:ScfFeedRow[]) {
  const esc=(v:string)=>v.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
  return '<?xml version="1.0" encoding="UTF-8"?><products>'+rows.map(r=>"<product><id>"+esc(r.item_id)+"</id><title>"+esc(r.title)+"</title><description>"+esc(r.description)+"</description><url>"+esc(r.url)+"</url><brand>"+esc(r.brand)+"</brand><seller_name>"+esc(r.seller_name)+"</seller_name><image_url>"+esc(r.image_url)+"</image_url><availability>"+r.availability+"</availability><price>"+esc(r.price)+"</price></product>").join("")+"</products>";
}
