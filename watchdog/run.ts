import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { audit, markdown } from './audit';
const out=process.argv[2] ?? 'watchdog-output';
const revision=process.env.GITHUB_SHA ?? 'local';
const report=await audit(undefined,Date.now(),revision);
await mkdir(out,{recursive:true});
await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
await writeFile(join(out,'report.md'),markdown(report));
console.log(JSON.stringify({status:report.status,checks:report.checks.length,findings:report.findings.length,output:out}));
// Review candidates are not confirmed failures. Transport failures are not passes.
if(report.status==='fail'||report.status==='incomplete')process.exitCode=1;
