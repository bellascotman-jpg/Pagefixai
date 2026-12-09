import { db } from "@/lib/db";
import { verifyFeedToken,buildDiscoveryRows,toXml } from "@/lib/scf/feed";
export const runtime="nodejs";
export async function GET(request:Request,{params}:{params:Promise<{integrationId:string}>}) {
 const {integrationId}=await params;const token=new URL(request.url).searchParams.get("token")||"";
 const config=await db.scfFeedConfig.findUnique({where:{storeIntegrationId:integrationId},select:{feedTokenHash:true,feedEnabled:true}});
 if(!config?.feedEnabled||!verifyFeedToken(token,config.feedTokenHash))return new Response("Not found",{status:404});
 try{return new Response(toXml(await buildDiscoveryRows(integrationId)),{headers:{"Content-Type":"application/xml; charset=utf-8","Cache-Control":"public, max-age=300, s-maxage=300"}});}
 catch{return new Response("Feed is not configured",{status:409});}
}
