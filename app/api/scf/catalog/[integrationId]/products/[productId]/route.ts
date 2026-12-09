import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
const schema=z.object({costOfGoods:z.number().min(0).max(1000000).nullable(),shippingCost:z.number().min(0).max(1000000).nullable(),returnRatePercent:z.number().min(0).max(100).nullable(),unitsSold30d:z.number().int().min(0).max(1000000).nullable(),daysSinceLastSale:z.number().int().min(0).max(100000).nullable()});
export async function PATCH(request:Request,{params}:{params:Promise<{integrationId:string;productId:string}>}) {
 const user=await getCurrentUser();if(!user)return NextResponse.json({error:"UNAUTHENTICATED"},{status:401});
 const {integrationId,productId}=await params;
 const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"INVALID_PRODUCT_COST_DATA"},{status:400});
 const result=await db.scfProductSnapshot.updateMany({where:{id:productId,userId:user.id,storeIntegrationId:integrationId},data:parsed.data});
 if(!result.count)return NextResponse.json({error:"PRODUCT_NOT_FOUND"},{status:404});
 return NextResponse.json({ok:true});
}
