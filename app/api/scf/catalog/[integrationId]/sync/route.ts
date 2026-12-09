import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { syncScfCatalog } from "@/lib/scf/sync";
export const runtime="nodejs";
export const maxDuration=60;
export async function POST(_request:Request,{params}:{params:Promise<{integrationId:string}>}) {
  const user=await getCurrentUser(); if(!user)return NextResponse.json({error:"UNAUTHENTICATED"},{status:401});
  const {integrationId}=await params;
  try { return NextResponse.json({ok:true,...await syncScfCatalog(user.id,integrationId,"manual")}); }
  catch(error) { const code=error instanceof Error?error.message:"SCF_SYNC_FAILED"; const message=code==="SHOPIFY_INTEGRATION_NOT_FOUND"?"Connect a Shopify store first.":code.includes("SHOPIFY_API_HTTP_401")||code.includes("SHOPIFY_API_HTTP_403")||code==="SHOPIFY_PERMISSION_DENIED"?"Shopify denied catalog access. Reconnect with read_products and read_inventory permissions, then retry.":code==="SHOPIFY_RATE_LIMITED"?"Shopify is temporarily throttling this store. Wait a minute and retry.":code==="SHOPIFY_CATALOG_QUERY_FAILED"?"Shopify returned an unexpected catalog response. Check API permissions and retry.":code==="SHOPIFY_CATALOG_PAGE_LIMIT_REACHED"?"This store exceeds the current 1,000-product sync batch limit. Contact support before running a larger import.":"The catalog sync failed. Check the store connection and permissions, then retry."; return NextResponse.json({error:code,message},{status:code==="SHOPIFY_INTEGRATION_NOT_FOUND"?404:502}); }
}
