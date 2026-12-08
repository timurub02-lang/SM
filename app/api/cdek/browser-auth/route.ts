import {personalAuth,sessionEmployee} from '@/lib/auth';
export const dynamic='force-dynamic';
export async function GET(req:Request){
 if(!personalAuth())return new Response(null,{status:403});
 const employee=await sessionEmployee(req.headers);
 return new Response(null,{status:!employee?401:employee.role==='admin'&&!employee.impersonation?204:403,headers:{'Cache-Control':'no-store'}});
}
