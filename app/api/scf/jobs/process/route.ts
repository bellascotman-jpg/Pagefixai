import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { processScfJobs } from "@/lib/scf/enrichment";
export const runtime="nodejs";
export const maxDuration=60;
function authorized(request:Request){const secret=process.env.CRON_SECRET;const supplied=request.headers.get("authorization")?.replace(/^Bearer\\s+/i,"")||"";if(!secret||!supplied)return false;const a=Buffer.from(secret),b=Buffer.from(supplied);return a.length===b.length&&timingSafeEqual(a,b);}
export async function GET(request:Request){if(!authorized(request))return NextResponse.json({error:"UNAUTHORIZED"},{status:401});return NextResponse.json(await processScfJobs());}
