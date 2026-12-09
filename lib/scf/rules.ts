import { db } from "@/lib/db";
import type { Prisma } from "@prisma/client";

export async function persistScfRuleSet(config:{
 userId:string;storeIntegrationId:string;minimumMarginPercent:unknown;maximumReturnRatePercent:unknown;
 coreSizeSuppressionPercent:unknown;slowMoverUnits30dThreshold:number;coreSizes:string[];defaultShippingCost:unknown;
}) {
 const rules=[
  ["MIN_MARGIN_PERCENT",{value:Number(config.minimumMarginPercent)}],
  ["MAX_RETURN_RATE_PERCENT",{value:Number(config.maximumReturnRatePercent)}],
  ["CORE_SIZE_UNAVAILABLE_PERCENT",{value:Number(config.coreSizeSuppressionPercent),coreSizes:config.coreSizes}],
  ["SLOW_MOVER_UNITS_30D",{value:config.slowMoverUnits30dThreshold}],
  ["DEFAULT_SHIPPING_COST",{value:config.defaultShippingCost===null?null:Number(config.defaultShippingCost)}],
 ] as const;
 for(const [ruleType,configuration] of rules) {
  await db.scfFirewallRule.upsert({
   where:{storeIntegrationId_ruleType:{storeIntegrationId:config.storeIntegrationId,ruleType}},
   create:{userId:config.userId,storeIntegrationId:config.storeIntegrationId,ruleType,configuration: configuration as Prisma.InputJsonValue},
   update:{userId:config.userId,configuration: configuration as Prisma.InputJsonValue,enabled:true},
  });
 }
}
