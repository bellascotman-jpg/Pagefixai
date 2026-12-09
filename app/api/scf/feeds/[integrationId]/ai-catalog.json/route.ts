import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifyFeedToken,buildDiscoveryRows } from "@/lib/scf/feed";
export const runtime="nodejs";
export async function GET(request:Request,{params}:{params:Promise<{integrationId:string}>}) {
 const {integrationId}=await params;const token=new URL(request.url).searchParams.get("token")||"";
 const config=await db.scfFeedConfig.findUnique({where:{storeIntegrationId:integrationId},select:{feedTokenHash:true,feedEnabled:true}});
 if(!config?.feedEnabled||!verifyFeedToken(token,config.feedTokenHash))return NextResponse.json({error:"FEED_UNAVAILABLE"},{status:404});
 try{return NextResponse.json(await buildDiscoveryRows(integrationId),{headers:{"Cache-Control":"public, max-age=60, s-maxage=60","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});}
 catch(error){return NextResponse.json({error:error instanceof Error?error.message:"FEED_BUILD_FAILED"},{status:409});}
}
