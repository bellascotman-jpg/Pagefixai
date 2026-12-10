import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
export async function PATCH(request:Request,{params}:{params:Promise<{integrationId:string;productId:string}>}) {
 const user=await getCurrentUser();if(!user)return NextResponse.json({error:"UNAUTHENTICATED"},{status:401});
 const {integrationId,productId}=await params;
 const body=await request.json().catch(()=>null) as {approvedForFeeds?:unknown}|null;
 if(!body||typeof body.approvedForFeeds!=="boolean")return NextResponse.json({error:"INVALID_APPROVAL_VALUE"},{status:400});
 const product=await db.scfProductSnapshot.findFirst({where:{id:productId,userId:user.id,storeIntegrationId:integrationId},select:{externalId:true}});
 if(!product)return NextResponse.json({error:"PRODUCT_NOT_FOUND"},{status:404});
 const result=await db.scfEnrichedProduct.updateMany({
  where:{userId:user.id,storeIntegrationId:integrationId,productExternalId:product.externalId,status:"COMPLETED"},
  data:{approvedForFeeds:body.approvedForFeeds,approvedAt:body.approvedForFeeds?new Date():null},
 });
 if(!result.count)return NextResponse.json({error:"ENRICHMENT_NOT_READY",message:"Generate a completed AI enrichment before approving it for public feeds."},{status:409});
 return NextResponse.json({ok:true,approvedForFeeds:body.approvedForFeeds});
}
