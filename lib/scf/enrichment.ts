import { createHash } from "node:crypto";
import { db } from "@/lib/db";

export type ProductInput = { userId: string; storeIntegrationId: string; externalId: string; title: string; description: string | null; vendor: string | null; productType: string | null; variants: unknown };
const MAX_TOKENS_PER_DAY = Math.max(3000, Number(process.env.SCF_DAILY_TOKEN_LIMIT || 30000));
const MAX_JOBS_PER_RUN = Math.min(2, Math.max(1, Number(process.env.SCF_JOBS_PER_RUN || 2)));
const MODEL = process.env.SCF_OPENAI_MODEL || "gpt-4.1-mini";
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  const record = value as Record<string, unknown>;
  return "{" + Object.keys(record).filter(key => record[key] !== undefined).sort().map(key => JSON.stringify(key) + ":" + stableStringify(record[key])).join(",") + "}";
}
export function scfEnrichmentVariants(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.slice(0,30).map(item => {
    const variant = item as { title?: unknown; selectedOptions?: unknown };
    const selectedOptions = Array.isArray(variant.selectedOptions) ? variant.selectedOptions.map(option => {
      const entry = option as { name?: unknown; value?: unknown };
      return { name: typeof entry.name === "string" ? entry.name : "", value: typeof entry.value === "string" ? entry.value : "" };
    }) : [];
    return { title: typeof variant.title === "string" ? variant.title : "", selectedOptions };
  });
}
export const scfProductFingerprint = (p: ProductInput) => createHash("sha256").update(stableStringify(p)).digest("hex");
const clean = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0, max) : "";
const stopWords = new Set(["with","from","that","this","your","their","they","them","into","over","under","and","the","for","are","can","use","used","product","products","suitable","designed"]);
function groundedClaim(value: unknown, sourceText: string, max: number) {
  const claim = clean(value,max);
  if (!claim) return "";
  const risky = /\b(cure|treat|medical|therapeutic|hypoallergenic|waterproof|fireproof|certified|guaranteed|eco[- ]friendly|sustainable|organic|non-toxic|compatible with|safe for|allergen|warranty)\b/i;
  if (risky.test(claim)) return "";
  const tokens = claim.toLowerCase().match(/[a-z0-9]{4,}/g)?.filter(t=>!stopWords.has(t)) ?? [];
  if (!tokens.length) return "";
  const supported = tokens.filter(t=>sourceText.includes(t)).length;
  return supported / tokens.length >= 0.65 ? claim : "";
}

async function enrich(product: ProductInput) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("SCF_AI_PROVIDER_NOT_CONFIGURED");
  const used = await db.scfAiUsage.aggregate({
    where: { userId: product.userId, createdAt: { gte: new Date(new Date().setHours(0,0,0,0)) } },
    _sum: { inputTokens: true, outputTokens: true },
  });
  const usedTokens = (used._sum.inputTokens ?? 0) + (used._sum.outputTokens ?? 0);
  if (usedTokens + 3000 > MAX_TOKENS_PER_DAY) throw new Error("SCF_DAILY_TOKEN_BUDGET_EXHAUSTED");
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST", headers: { authorization: "Bearer " + apiKey, "content-type": "application/json" },
    body: JSON.stringify({
      model: MODEL, store: false, max_output_tokens: 900,
      input: [
        { role: "system", content: "You are a factual commerce catalog enrichment engine. Use only facts explicitly present in supplied product data. Do not infer medical, safety, compatibility, material, performance, size, sustainability, origin, certification, or warranty claims. If unsupported, return an empty string or empty list. Never invent facts." },
        { role: "user", content: "Return a JSON object with ai_use_cases (array), ai_target_persona, ai_problem_solved, ai_compatibility_notes, ai_comparison_summary. Use only these source facts: " + JSON.stringify({title:product.title,description:product.description,brand:product.vendor,category:product.productType,variants:scfEnrichmentVariants(product.variants)}) }
      ],
      text: { format: { type: "json_schema", name: "scf_product_enrichment", strict: true, schema: {
        type: "object", additionalProperties: false,
        required: ["ai_use_cases","ai_target_persona","ai_problem_solved","ai_compatibility_notes","ai_comparison_summary"],
        properties: { ai_use_cases: {type:"array",items:{type:"string"},maxItems:5}, ai_target_persona:{type:"string"}, ai_problem_solved:{type:"string"}, ai_compatibility_notes:{type:"string"}, ai_comparison_summary:{type:"string"} }
      }}}
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error("SCF_AI_PROVIDER_HTTP_" + response.status);
  const payload = await response.json() as { output_text?: string; output?: { content?: { type?: string; text?: string }[] }[]; usage?: { input_tokens?: number; output_tokens?: number } };
  const inputTokens = payload.usage?.input_tokens ?? 0, outputTokens = payload.usage?.output_tokens ?? 0;
  await db.scfAiUsage.create({data:{userId:product.userId,storeIntegrationId:product.storeIntegrationId,productExternalId:product.externalId,model:MODEL,inputTokens,outputTokens}});
  if (usedTokens + inputTokens + outputTokens > MAX_TOKENS_PER_DAY) throw new Error("SCF_DAILY_TOKEN_BUDGET_EXHAUSTED");
  const outputText = payload.output_text ?? payload.output?.flatMap(item => item.content ?? []).filter(part => part.type === "output_text" && typeof part.text === "string").map(part => part.text).join("");
  if (!outputText) throw new Error("SCF_AI_EMPTY_RESPONSE");
  const parsed = JSON.parse(outputText) as Record<string, unknown>;
  const sourceText = JSON.stringify({title:product.title,description:product.description,vendor:product.vendor,productType:product.productType,variants:scfEnrichmentVariants(product.variants)}).toLowerCase();
  const useCases = Array.isArray(parsed.ai_use_cases) ? parsed.ai_use_cases.filter((v): v is string => typeof v === "string").slice(0,5).map(v => groundedClaim(v,sourceText,180)).filter(Boolean) : [];
  const values = {
    aiUseCases: useCases, aiTargetPersona: groundedClaim(parsed.ai_target_persona,sourceText,240),
    aiProblemSolved: groundedClaim(parsed.ai_problem_solved,sourceText,400), aiCompatibilityNotes: groundedClaim(parsed.ai_compatibility_notes,sourceText,400),
    aiComparisonSummary: groundedClaim(parsed.ai_comparison_summary,sourceText,400),
  };
  const hasData = useCases.length > 0 || Object.values(values).some(v => typeof v === "string" && v.length > 0);
  await db.scfEnrichedProduct.upsert({
    where: { storeIntegrationId_productExternalId: {storeIntegrationId:product.storeIntegrationId,productExternalId:product.externalId} },
    create: {userId:product.userId,storeIntegrationId:product.storeIntegrationId,productExternalId:product.externalId,sourceFingerprint:scfProductFingerprint(product),...values,status:hasData?"COMPLETED":"NEEDS_REVIEW",model:MODEL,inputTokens,outputTokens,enrichedAt:new Date(),validationNotes:hasData?["Only outputs passing conservative source-term checks were retained; human review is still recommended."]:["Source data did not support additional product claims."]},
    update: {sourceFingerprint:scfProductFingerprint(product),...values,status:hasData?"COMPLETED":"NEEDS_REVIEW",approvedForFeeds:false,approvedAt:null,model:MODEL,inputTokens,outputTokens,enrichedAt:new Date(),validationNotes:hasData?["Only outputs passing conservative source-term checks were retained; human review is still recommended."]:["Source data did not support additional product claims."]},
  });
}

export async function processScfJobs(userId?: string, storeIntegrationId?: string) {
  await db.scfJob.updateMany({where:{status:"RUNNING",startedAt:{lt:new Date(Date.now()-10*60*1000)},...(userId?{userId}:{}),...(storeIntegrationId?{storeIntegrationId}:{})},data:{status:"QUEUED",startedAt:null,availableAt:new Date(),errorCode:"SCF_STALE_JOB_RECOVERED"}});
  const jobs = await db.scfJob.findMany({where:{status:"QUEUED",availableAt:{lte:new Date()},...(userId?{userId}:{}),...(storeIntegrationId?{storeIntegrationId}:{})},orderBy:{createdAt:"asc"},take:MAX_JOBS_PER_RUN});
  let completed=0, failed=0, skipped=0;
  for (const job of jobs) {
    const claimed = await db.scfJob.updateMany({where:{id:job.id,status:"QUEUED"},data:{status:"RUNNING",startedAt:new Date(),attempts:{increment:1}}});
    if (!claimed.count) continue;
    try {
      if (job.jobType !== "ENRICH_PRODUCT" || !job.productExternalId) throw new Error("SCF_JOB_TYPE_UNSUPPORTED");
      const p = await db.scfProductSnapshot.findFirst({where:{userId:job.userId,storeIntegrationId:job.storeIntegrationId,externalId:job.productExternalId}});
      if (!p || p.productStatus !== "ACTIVE") { await db.scfJob.update({where:{id:job.id},data:{status:"SKIPPED",completedAt:new Date(),errorCode:"SCF_PRODUCT_NOT_ACTIVE"}}); skipped++; continue; }
      const input: ProductInput = {userId:p.userId,storeIntegrationId:p.storeIntegrationId,externalId:p.externalId,title:p.title,description:p.description,vendor:p.vendor,productType:p.productType,variants:scfEnrichmentVariants(p.variants)};
      const current = await db.scfEnrichedProduct.findUnique({where:{storeIntegrationId_productExternalId:{storeIntegrationId:job.storeIntegrationId,productExternalId:job.productExternalId}}});
      if (current?.sourceFingerprint === scfProductFingerprint(input) && current.status === "COMPLETED") {
        await db.scfJob.update({where:{id:job.id},data:{status:"SKIPPED",completedAt:new Date()}}); skipped++; continue;
      }
      await enrich(input);
      const latestSync = await db.scfFeedSyncLog.findFirst({where:{userId:job.userId,storeIntegrationId:job.storeIntegrationId,status:"COMPLETED"},orderBy:{startedAt:"desc"},select:{id:true}});
      if (latestSync) await db.scfFeedSyncLog.update({where:{id:latestSync.id},data:{productsEnriched:{increment:1}}});
      await db.scfJob.update({where:{id:job.id},data:{status:"COMPLETED",completedAt:new Date(),errorCode:null}}); completed++;
    } catch (error) {
      const code = error instanceof Error ? error.message.slice(0,120) : "SCF_JOB_FAILED";
      const terminal = job.attempts + 1 >= job.maxAttempts || code === "SCF_AI_PROVIDER_NOT_CONFIGURED" || code === "SCF_DAILY_TOKEN_BUDGET_EXHAUSTED";
      await db.scfJob.update({where:{id:job.id},data:{status:terminal?"FAILED":"QUEUED",availableAt:new Date(Date.now()+Math.min(3600000,30000*2**job.attempts)),errorCode:code,completedAt:terminal?new Date():null}});
      failed++;
    }
    await new Promise(resolve => setTimeout(resolve,1100));
  }
  return {processed:jobs.length,completed,failed,skipped,configured:Boolean(process.env.OPENAI_API_KEY),dailyTokenLimit:MAX_TOKENS_PER_DAY};
}
