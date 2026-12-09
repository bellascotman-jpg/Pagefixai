import { db } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { readShopifyCatalog, readShopifySalesMetrics } from "./shopify";
import { evaluateScfProduct } from "./firewall";
import { persistScfRuleSet } from "./rules";
import { scfProductFingerprint, scfEnrichmentVariants } from "./enrichment";

export async function syncScfCatalog(userId: string, integrationId: string, trigger = "manual") {
  const integration = await db.storeIntegration.findFirst({
    where: { id: integrationId, userId, platform: "SHOPIFY", status: { not: "DISCONNECTED" } },
    include: { store: true },
  });
  if (!integration) throw new Error("SHOPIFY_INTEGRATION_NOT_FOUND");
  const log = await db.scfFeedSyncLog.create({ data: { userId, storeIntegrationId: integrationId, trigger, status: "RUNNING" } });
  try {
    const products = await readShopifyCatalog(integration);
    const config = await db.scfFeedConfig.upsert({
      where: { storeIntegrationId: integrationId },
      create: { userId, storeIntegrationId: integrationId, storeName: integration.store.name || integration.shopDomain },
      update: { userId, storeName: integration.store.name || integration.shopDomain },
    });
    await persistScfRuleSet(config);
    let eligible = 0, suppressed = 0;
    const seenIds = products.map(p => p.externalId);
    if (seenIds.length) {
      await db.scfProductSnapshot.updateMany({ where: { userId, storeIntegrationId: integrationId, externalId: { notIn: seenIds } }, data: { productStatus: "DELETED", availability: "out_of_stock", inventoryQuantity: 0, lastSyncedAt: new Date() } });
    } else {
      await db.scfProductSnapshot.updateMany({ where: { userId, storeIntegrationId: integrationId }, data: { productStatus: "DELETED", availability: "out_of_stock", inventoryQuantity: 0, lastSyncedAt: new Date() } });
    }
    const [existingEnrichments, activeJobs] = await Promise.all([
      db.scfEnrichedProduct.findMany({
        where: { userId, storeIntegrationId: integrationId },
        select: { productExternalId: true, sourceFingerprint: true, status: true, approvedForFeeds: true },
      }),
      db.scfJob.findMany({
        where: { userId, storeIntegrationId: integrationId, status: { in: ["QUEUED", "RUNNING"] } },
        select: { productExternalId: true },
      }),
    ]);
    const enrichmentMap = new Map(existingEnrichments.map(item => [item.productExternalId, item]));
    const activeJobIds = new Set(activeJobs.map(item => item.productExternalId).filter((id): id is string => Boolean(id)));
    const concurrency = 8;
    for (let offset = 0; offset < products.length; offset += concurrency) {
      const batch = products.slice(offset, offset + concurrency);
      await Promise.all(batch.map(async p => {
        const variantCosts = p.variants.map(v => v.costOfGoods).filter((v): v is string => v !== null);
        const importedCost = variantCosts.length === p.variants.length && p.variants.length > 0 && p.variants.every(v => v.costCurrency === p.currency) && new Set(variantCosts).size === 1 ? variantCosts[0] : null;
        const snapshot = await db.scfProductSnapshot.upsert({
          where: { storeIntegrationId_externalId: { storeIntegrationId: integrationId, externalId: p.externalId } },
          create: { userId, storeIntegrationId: integrationId, externalId: p.externalId, title: p.title, productStatus: p.status, productCreatedAt: p.createdAt ? new Date(p.createdAt) : null,
            description: p.description, vendor: p.vendor, productType: p.productType, productUrl: p.productUrl,
            imageUrl: p.imageUrl, price: p.price, currency: p.currency, inventoryQuantity: p.inventoryQuantity,
            availability: p.availability, variants: JSON.parse(JSON.stringify(p.variants)) as Prisma.InputJsonValue, rawData: JSON.parse(JSON.stringify(p.rawData ?? {})) as Prisma.InputJsonValue, costOfGoods: importedCost },
          update: { title: p.title, productStatus: p.status, productCreatedAt: p.createdAt, description: p.description, vendor: p.vendor, productType: p.productType,
            productUrl: p.productUrl, imageUrl: p.imageUrl, price: p.price, currency: p.currency,
            inventoryQuantity: p.inventoryQuantity, availability: p.availability, variants: JSON.parse(JSON.stringify(p.variants)) as Prisma.InputJsonValue,
            rawData: JSON.parse(JSON.stringify(p.rawData ?? {})) as Prisma.InputJsonValue, ...(importedCost !== null ? { costOfGoods: importedCost } : {}), lastSyncedAt: new Date() },
        });
        const enrichmentInput = { userId, storeIntegrationId: integrationId, externalId: p.externalId, title: p.title, description: p.description, vendor: p.vendor, productType: p.productType, variants: scfEnrichmentVariants(p.variants) };
        const existingEnrichment = enrichmentMap.get(p.externalId);
        const needsEnrichment = !existingEnrichment || existingEnrichment.sourceFingerprint !== scfProductFingerprint(enrichmentInput);
        if (existingEnrichment?.approvedForFeeds && needsEnrichment) await db.scfEnrichedProduct.updateMany({where:{userId,storeIntegrationId:integrationId,productExternalId:p.externalId},data:{approvedForFeeds:false,approvedAt:null}});
        const decision = evaluateScfProduct(snapshot, config, existingEnrichment?.status === "COMPLETED" && existingEnrichment.approvedForFeeds && !needsEnrichment);
        if (decision.status === "ELIGIBLE") eligible++;
        if (decision.status === "SUPPRESSED") suppressed++;
        if (p.status === "ACTIVE" && process.env.OPENAI_API_KEY && needsEnrichment && !activeJobIds.has(p.externalId)) await db.scfJob.upsert({
          where: { storeIntegrationId_productExternalId_jobType_status: { storeIntegrationId: integrationId, productExternalId: p.externalId, jobType: "ENRICH_PRODUCT", status: "QUEUED" } },
          create: { userId, storeIntegrationId: integrationId, productExternalId: p.externalId, jobType: "ENRICH_PRODUCT" },
          update: { availableAt: new Date(), errorCode: null },
        });
      }));
    }
    await db.scfFeedSyncLog.update({ where: { id: log.id }, data: { status: "COMPLETED", productsSeen: products.length, productsEligible: eligible, productsSuppressed: suppressed, completedAt: new Date() } });
    return { productsSeen: products.length, productsEligible: eligible, productsSuppressed: suppressed, syncLogId: log.id };
  } catch (error) {
    await db.scfFeedSyncLog.update({ where: { id: log.id }, data: { status: "FAILED", errorCode: error instanceof Error ? error.message.slice(0, 120) : "SCF_SYNC_FAILED", completedAt: new Date() } });
    throw error;
  }
}


export async function syncScfSalesMetrics(userId: string, integrationId: string) {
  const integration = await db.storeIntegration.findFirst({
    where: { id: integrationId, userId, platform: "SHOPIFY", status: { not: "DISCONNECTED" } },
  });
  if (!integration) throw new Error("SHOPIFY_INTEGRATION_NOT_FOUND");
  const log = await db.scfFeedSyncLog.create({data:{userId,storeIntegrationId:integrationId,trigger:"orders_30d",status:"RUNNING"}});
  try {
    const result = await readShopifySalesMetrics(integration);
    const products = await db.scfProductSnapshot.findMany({
      where:{userId,storeIntegrationId:integrationId,productStatus:"ACTIVE"},
      select:{id:true,externalId:true},
    });
    const concurrency=8;
    for(let offset=0;offset<products.length;offset+=concurrency){
      await Promise.all(products.slice(offset,offset+concurrency).map(async product=>{
        const metric=result.metrics.get(product.externalId);
        await db.scfProductSnapshot.updateMany({
          where:{id:product.id,userId,storeIntegrationId:integrationId},
          data:{unitsSold30d:metric?.unitsSold30d??0,daysSinceLastSale:metric?.daysSinceLastSale??90},
        });
      }));
    }
    await db.scfFeedSyncLog.update({where:{id:log.id},data:{status:"COMPLETED",productsSeen:products.length,completedAt:new Date()}});
    return {ordersSeen:result.ordersSeen,productsUpdated:products.length,windowDays:result.windowDays};
  } catch(error) {
    const code=error instanceof Error?error.message.slice(0,120):"SCF_ORDER_METRICS_FAILED";
    await db.scfFeedSyncLog.update({where:{id:log.id},data:{status:"FAILED",errorCode:code,completedAt:new Date()}});
    throw error;
  }
}
