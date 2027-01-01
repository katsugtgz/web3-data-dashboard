import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { audit, markdown } from './audit';
import { collectDashboardContext } from './dashboard-context';
import { repairPlan } from './repair-plan';
const out=process.argv[2] ?? 'watchdog-output';
const revision=process.env.GITHUB_SHA ?? 'local';
const context=collectDashboardContext();
const report=await audit(undefined,Date.now(),revision,context.observe);
await mkdir(out,{recursive:true});
await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
await writeFile(join(out,'report.md'),markdown(report));
await writeFile(join(out,'repair-plan.json'),JSON.stringify(repairPlan(report),null,2)+'\n');
await writeFile(join(out,'dashboard-context.json'),JSON.stringify(context.finish(report),null,2)+'\n');
console.log(JSON.stringify({status:report.status,checks:report.checks.length,findings:report.findings.length,output:out}));
// Review candidates are not confirmed failures. Transport failures are not passes.
if(report.status==='fail'||report.status==='incomplete')process.exitCode=1;
