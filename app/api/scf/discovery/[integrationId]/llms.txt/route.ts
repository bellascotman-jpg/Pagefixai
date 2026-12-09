import { db } from "@/lib/db";
import { verifyFeedToken,getDiscoveryKit } from "@/lib/scf/feed";
export const runtime="nodejs";
export async function GET(request:Request,{params}:{params:Promise<{integrationId:string}>}) {
 const {integrationId}=await params;const token=new URL(request.url).searchParams.get("token")||"";
 const config=await db.scfFeedConfig.findUnique({where:{storeIntegrationId:integrationId},select:{feedTokenHash:true,feedEnabled:true}});
 if(!config?.feedEnabled||!verifyFeedToken(token,config.feedTokenHash))return new Response("Not found",{status:404});
 const kit=await getDiscoveryKit(integrationId,token);
 return new Response(kit.llmsTxt,{headers:{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"public, max-age=60, s-maxage=60","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
}
