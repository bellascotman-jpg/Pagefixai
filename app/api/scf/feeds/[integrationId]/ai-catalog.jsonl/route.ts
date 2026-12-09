import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifyFeedToken,buildDiscoveryRows } from "@/lib/scf/feed";
export const runtime="nodejs";
export async function GET(request:Request,{params}:{params:Promise<{integrationId:string}>}) {
 const {integrationId}=await params;const token=new URL(request.url).searchParams.get("token")||"";
 const config=await db.scfFeedConfig.findUnique({where:{storeIntegrationId:integrationId},select:{feedTokenHash:true,feedEnabled:true}});
 if(!config?.feedEnabled||!verifyFeedToken(token,config.feedTokenHash))return new Response("Not found",{status:404});
 try{const rows=await buildDiscoveryRows(integrationId);return new Response(rows.map(r=>JSON.stringify(r)).join("\n")+"\n",{headers:{"Content-Type":"application/x-ndjson; charset=utf-8","Cache-Control":"public, max-age=60, s-maxage=60","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});}
 catch{return new Response("Feed is not configured",{status:409});}
}
