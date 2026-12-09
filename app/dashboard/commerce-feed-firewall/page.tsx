import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import ScfDashboard from "@/components/scf/scf-dashboard";
import "./scf.css";

export const dynamic="force-dynamic";
export default async function CommerceFeedFirewallPage(){
 const user=await getCurrentUser();if(!user)redirect("/auth?mode=login");
 const integration=await db.storeIntegration.findFirst({where:{userId:user.id,platform:"SHOPIFY",status:{not:"DISCONNECTED"}},orderBy:{createdAt:"desc"},include:{store:true}});
 return <ScfDashboard integrationId={integration?.id??null} storeName={integration?.store.name??integration?.shopDomain??null}/>;
}
