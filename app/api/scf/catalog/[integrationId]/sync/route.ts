import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { syncScfCatalog } from "@/lib/scf/sync";
export const runtime="nodejs";
export const maxDuration=60;
export async function POST(_request:Request,{params}:{params:Promise<{integrationId:string}>}) {
  const user=await getCurrentUser(); if(!user)return NextResponse.json({error:"UNAUTHENTICATED"},{status:401});
  const {integrationId}=await params;
  try { return NextResponse.json({ok:true,...await syncScfCatalog(user.id,integrationId,"manual")}); }
  catch(error) { const code=error instanceof Error?error.message:"SCF_SYNC_FAILED"; return NextResponse.json({error:code,message:code==="SHOPIFY_INTEGRATION_NOT_FOUND"?"Connect a Shopify store first.":"The catalog sync failed. Check the store connection and permissions, then retry."},{status:code==="SHOPIFY_INTEGRATION_NOT_FOUND"?404:502}); }
}
