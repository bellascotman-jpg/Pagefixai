import { describe,expect,it } from "vitest";
import { evaluateScfProduct } from "@/lib/scf/firewall";
const config={coreSizes:["M","L"],minimumMarginPercent:20,maximumReturnRatePercent:15,coreSizeSuppressionPercent:50,slowMoverUnits30dThreshold:2,defaultShippingCost:5};
const base={productCreatedAt:new Date(Date.now()-90*24*60*60*1000),price:100,currency:"USD",costOfGoods:50,shippingCost:10,returnRatePercent:5,inventoryQuantity:8,availability:"in_stock",unitsSold30d:10,daysSinceLastSale:2,variants:[
{id:"1",title:"Medium",sku:null,barcode:null,imageUrl:null,price:"100",inventoryQuantity:5,availableForSale:true,selectedOptions:[{name:"Size",value:"M"}],costOfGoods:"50",costCurrency:"USD"},
{id:"2",title:"Large",sku:null,price:"100",inventoryQuantity:3,availableForSale:true,selectedOptions:[{name:"Size",value:"L"}],costOfGoods:"50",costCurrency:"USD"}
]};
describe("SCF profit and inventory firewall",()=>{
 it("requires verified financial inputs before approving ads",()=>{
  const unknownCosts=base.variants.map(v=>({...v,costOfGoods:null,costCurrency:null}));
  const result=evaluateScfProduct({...base,costOfGoods:null,variants:unknownCosts},config,false);
  expect(result.status).toBe("NEEDS_REVIEW");
  expect(result.eligible).toBe(false);
 });
 it("suppresses products below the configured contribution margin",()=>{
  const result=evaluateScfProduct({...base,costOfGoods:80,shippingCost:10},config,false);
  expect(result.status).toBe("SUPPRESSED");
  expect(result.reasons.some(x=>x.includes("below the configured"))).toBe(true);
 });
 it("uses the worst verified variant margin when variant costs differ",()=>{
  const result=evaluateScfProduct({...base,costOfGoods:null},config,false);
  expect(result.status).toBe("ELIGIBLE");
  const weakVariant=[{...base.variants[0],costOfGoods:"95"},base.variants[1]];
  const suppressed=evaluateScfProduct({...base,costOfGoods:null,variants:weakVariant},config,false);
  expect(suppressed.status).toBe("SUPPRESSED");
 });
 it("does not suppress a core-size curve at exactly the configured threshold",()=>{
  const variants=[base.variants[0],{...base.variants[1],availableForSale:false,inventoryQuantity:0}];
  const result=evaluateScfProduct({...base,variants},config,false);
  expect(result.status).toBe("ELIGIBLE");
  expect(result.labels).not.toContain("broken_size_curve");
 });
 it("suppresses products when unavailable core sizes exceed the configured threshold",()=>{
  const variants=[base.variants[0],{...base.variants[1],availableForSale:false,inventoryQuantity:0},{...base.variants[1],id:"3",title:"Extra Large",selectedOptions:[{name:"Size",value:"XL"}],availableForSale:false,inventoryQuantity:0}];
  const result=evaluateScfProduct({...base,variants},{...config,coreSizes:["M","L","XL"]},false);
  expect(result.status).toBe("SUPPRESSED");
  expect(result.labels).toContain("broken_size_curve");
 });
 it("labels slow movers only when merchant sales data exists",()=>{
  const result=evaluateScfProduct({...base,unitsSold30d:1},config,false);
  expect(result.labels).toContain("slow_mover");
  const unknown=evaluateScfProduct({...base,unitsSold30d:null},config,false);
  expect(unknown.labels).not.toContain("slow_mover");
  const newProduct=evaluateScfProduct({...base,productCreatedAt:new Date()},config,false);
  expect(newProduct.labels).not.toContain("slow_mover");
 });
 it("labels enriched products without changing their firewall eligibility",()=>{
  const result=evaluateScfProduct(base,config,true);
  expect(result.status).toBe("ELIGIBLE");
  expect(result.labels).toContain("ai_enriched");
 });
});
