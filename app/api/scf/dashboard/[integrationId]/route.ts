import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { createFeedToken,hashFeedToken } from "@/lib/scf/feed";
import { evaluateScfProduct } from "@/lib/scf/firewall";
import { processScfJobs } from "@/lib/scf/enrichment";
import { persistScfRuleSet } from "@/lib/scf/rules";
import { syncScfSalesMetrics } from "@/lib/scf/sync";
export const runtime="nodejs";
export const maxDuration=60;
const settingsSchema=z.object({
 storeName:z.string().trim().min(2).max(70).refine(v=>!["unknown","null","n/a","my store"].includes(v.toLowerCase()),"Enter your real merchant display name."),
 storeCountry:z.string().length(2).transform(v=>v.toUpperCase()),
 targetCountries:z.array(z.string().length(2)).min(1).max(30),
 coreSizes:z.array(z.string().trim().min(1).max(30)).max(30),
 minimumMarginPercent:z.number().min(0).max(95),
 maximumReturnRatePercent:z.number().min(0).max(100),
 coreSizeSuppressionPercent:z.number().min(1).max(100),
 slowMoverUnits30dThreshold:z.number().int().min(0).max(10000),
 defaultShippingCost:z.number().min(0).max(100000).nullable(),
});
export async function GET(_r:Request,{params}:{params:Promise<{integrationId:string}>}) {
 const user=await getCurrentUser();if(!user)return NextResponse.json({error:"UNAUTHENTICATED"},{status:401});
 const {integrationId}=await params;
 const integration=await db.storeIntegration.findFirst({where:{id:integrationId,userId:user.id,platform:"SHOPIFY",status:{not:"DISCONNECTED"}},include:{store:true}});
 if(!integration)return NextResponse.json({error:"SHOPIFY_INTEGRATION_NOT_FOUND"},{status:404});
 const config=await db.scfFeedConfig.upsert({where:{storeIntegrationId:integrationId},create:{userId:user.id,storeIntegrationId:integrationId,storeName:integration.store.name||integration.shopDomain},update:{}});
 await persistScfRuleSet(config);
 const [products,queued,logs,usage]=await Promise.all([
  db.scfProductSnapshot.findMany({where:{userId:user.id,storeIntegrationId:integrationId},orderBy:{title:"asc"},take:250}),
  db.scfJob.groupBy({by:["status"],where:{userId:user.id,storeIntegrationId:integrationId},_count:{_all:true}}),
  db.scfFeedSyncLog.findMany({where:{userId:user.id,storeIntegrationId:integrationId},orderBy:{startedAt:"desc"},take:8}),
  db.scfAiUsage.aggregate({where:{userId:user.id,createdAt:{gte:new Date(new Date().setHours(0,0,0,0))}},_sum:{inputTokens:true,outputTokens:true}}),
 ]);
 const enriched=await db.scfEnrichedProduct.findMany({where:{userId:user.id,storeIntegrationId:integrationId},select:{productExternalId:true,status:true,approvedForFeeds:true,aiUseCases:true,aiTargetPersona:true,aiProblemSolved:true,aiCompatibilityNotes:true,aiComparisonSummary:true,validationNotes:true}});
 const enrichedMap=new Map(enriched.map(x=>[x.productExternalId,x]));
 const approvedEnrichedSet=new Set(enriched.filter(x=>x.status==="COMPLETED"&&x.approvedForFeeds).map(x=>x.productExternalId));
 const productRows=products.map(p=>{const d=evaluateScfProduct(p,config,approvedEnrichedSet.has(p.externalId));return{id:p.id,externalId:p.externalId,title:p.title,price:p.price?.toString()??null,currency:p.currency,inventoryQuantity:p.inventoryQuantity,availability:p.availability,costOfGoods:p.costOfGoods?.toString()??null,shippingCost:p.shippingCost?.toString()??null,returnRatePercent:p.returnRatePercent?.toString()??null,unitsSold30d:p.unitsSold30d,daysSinceLastSale:p.daysSinceLastSale,enrichment:enrichedMap.get(p.externalId)??null,decision:d};});
 return NextResponse.json({aiProviderConfigured:Boolean(process.env.OPENAI_API_KEY),integration:{id:integration.id,shopDomain:integration.shopDomain,storeName:integration.store.name},config:{storeName:config.storeName,storeCountry:config.storeCountry,targetCountries:config.targetCountries,coreSizes:config.coreSizes,minimumMarginPercent:Number(config.minimumMarginPercent),maximumReturnRatePercent:Number(config.maximumReturnRatePercent),coreSizeSuppressionPercent:Number(config.coreSizeSuppressionPercent),slowMoverUnits30dThreshold:config.slowMoverUnits30dThreshold,defaultShippingCost:config.defaultShippingCost===null?null:Number(config.defaultShippingCost),feedEnabled:config.feedEnabled,hasFeedToken:Boolean(config.feedTokenHash)},metrics:{products:products.length,eligible:productRows.filter(p=>p.decision.status==="ELIGIBLE").length,suppressed:productRows.filter(p=>p.decision.status==="SUPPRESSED").length,needsReview:productRows.filter(p=>p.decision.status==="NEEDS_REVIEW").length,enriched:approvedEnrichedSet.size,aiTokensUsedToday:(usage._sum.inputTokens??0)+(usage._sum.outputTokens??0),jobCounts:queued},products:productRows,logs});
}
export async function POST(request:Request,{params}:{params:Promise<{integrationId:string}>}) {
 const user=await getCurrentUser();if(!user)return NextResponse.json({error:"UNAUTHENTICATED"},{status:401});
 const {integrationId}=await params;
 const integration=await db.storeIntegration.findFirst({where:{id:integrationId,userId:user.id,platform:"SHOPIFY",status:{not:"DISCONNECTED"}},select:{id:true}});
 if(!integration)return NextResponse.json({error:"SHOPIFY_INTEGRATION_NOT_FOUND"},{status:404});
 const body=await request.json().catch(()=>({})) as {action?:string;settings?:unknown};
 if(body.action==="save-settings"){
  const parsed=settingsSchema.safeParse(body.settings);if(!parsed.success)return NextResponse.json({error:"INVALID_SETTINGS",details:parsed.error.flatten()},{status:400});
  const s=parsed.data;
  const updated=await db.scfFeedConfig.update({where:{storeIntegrationId:integrationId},data:{storeName:s.storeName,storeCountry:s.storeCountry,targetCountries:s.targetCountries,coreSizes:s.coreSizes,minimumMarginPercent:s.minimumMarginPercent,maximumReturnRatePercent:s.maximumReturnRatePercent,coreSizeSuppressionPercent:s.coreSizeSuppressionPercent,slowMoverUnits30dThreshold:s.slowMoverUnits30dThreshold,defaultShippingCost:s.defaultShippingCost}});
  await persistScfRuleSet(updated);
  return NextResponse.json({ok:true});
 }
 if(body.action==="rotate-feed-token"){
  const token=createFeedToken();
  await db.scfFeedConfig.update({where:{storeIntegrationId:integrationId},data:{feedTokenHash:hashFeedToken(token),feedEnabled:true}});
  return NextResponse.json({ok:true,token});
 }
 if(body.action==="disable-feed"){
  await db.scfFeedConfig.update({where:{storeIntegrationId:integrationId},data:{feedEnabled:false}});
  return NextResponse.json({ok:true});
 }
 if(body.action==="sync-sales"){
  try{return NextResponse.json({ok:true,...await syncScfSalesMetrics(user.id,integrationId)});}
  catch(error){const code=error instanceof Error?error.message:"SCF_ORDER_METRICS_FAILED";const message=code==="SHOPIFY_PERMISSION_DENIED"?"Shopify order access is not enabled. Reconnect with read_orders permission, then retry.":code==="SHOPIFY_RATE_LIMITED"?"Shopify is temporarily throttling order reads. Wait a minute and retry.":code==="SHOPIFY_ORDER_PAGE_LIMIT_REACHED"||code==="SHOPIFY_ORDER_LINE_ITEM_LIMIT_REACHED"?"This store has more recent order data than the current safe import limit. Narrow the date range or request a larger batch implementation.":"Could not import order metrics. Confirm read_orders access and retry.";return NextResponse.json({error:code,message},{status:502});}
 }
 if(body.action==="process-jobs")return NextResponse.json({ok:true,...await processScfJobs(user.id,integrationId)});
 return NextResponse.json({error:"UNKNOWN_ACTION"},{status:400});
}
