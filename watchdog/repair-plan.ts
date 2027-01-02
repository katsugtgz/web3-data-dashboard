import { createHash } from 'node:crypto';
import type { Report } from './audit';

const POLICY = 'radar-repair-plan-v1';
const MAX_FINDINGS = 4096;
const MAX_CHECKS = 32;
const KEY = /^[A-Za-z0-9:_./-]{1,160}$/;
const SURFACES = new Set(['live:feed:score', 'live:feed:new', 'snapshot:feed']);
const REPAIR_CANDIDATES = new Set(['duplicate_feed_id', 'item_timestamp_conflict', 'invalid_deadline']);
const REVIEW_CANDIDATES = new Set(['policy_candidate','free_fee_conflict','invalid_reward_claim','publisher_count_inconsistent','historical_policy_review','excluded_content','feed_fidelity_review','public_drop_noise_candidate','cross_sort_material_conflict','duplicate_feed_project_review']);
const UNKNOWN_RULES = new Set(['stale_data','invalid_timestamp','observation_unavailable','snapshot_refresh_failed']);
export type RepairIncident = {
  incident_id: string;
  rule: string;
  entity_digest: string;
  status: 'blocked_missing_evidence' | 'blocked_unknown_or_stale' | 'requires_source_review';
  surfaces: string[];
  fingerprints: string[];
};
const hash = (s: string) => createHash('sha256').update(s).digest('hex');

export function repairPlan(report: Report) {
  const incidents = new Map<string, RepairIncident>();
  const blocked = new Set<string>();
  const revision = typeof report?.revision === 'string' && /^[0-9a-f]{40}$/.test(report.revision) ? report.revision : null;
  const observedAt = typeof report?.observed_at === 'string' && Number.isFinite(Date.parse(report.observed_at)) ? new Date(report.observed_at).toISOString() : null;
  const base = { schema_version: 1, policy: POLICY, mode: 'plan_only', observed_at: observedAt, revision,
    status: 'invalid_report', actions: [] as never[], incidents: [] as RepairIncident[],
    limitation: 'Watchdog report is not a raw-row capture. No projection, repair, issue write, or recovery is authorized by this artifact.' };
  if (report?.schema_version !== 1 || report.mode !== 'read_only' ||
      !['pass','review','fail','incomplete'].includes(report.status) ||
      typeof report.observed_at !== 'string' || !Number.isFinite(Date.parse(report.observed_at)) ||
      !Array.isArray(report.findings) || report.findings.length > MAX_FINDINGS ||
      !Array.isArray(report.checks) || report.checks.length > MAX_CHECKS) return base;
  const observed = new Set<string>();
  for (const check of report.checks) {
    if (!check || typeof check.surface !== 'string') return base;
    if (SURFACES.has(check.surface)) {
      if (observed.has(check.surface) || blocked.has(check.surface)) return base;
      if (check.status === 'observed' && typeof check.sha256 === 'string' && /^[a-f0-9]{64}$/.test(check.sha256) &&
          (check.surface === 'snapshot:feed' ? check.complete !== false : check.complete === true)) observed.add(check.surface);
      else blocked.add(check.surface);
    }
  }
  for (const finding of report.findings) {
    if (!finding || typeof finding.rule !== 'string' || typeof finding.surface !== 'string' || typeof finding.key !== 'string'
      || finding.key.length > 256 || typeof finding.fingerprint !== 'string' || !/^[a-f0-9]{24}$/.test(finding.fingerprint) ||
      !['fail','review','unavailable'].includes(finding.severity)) return base;
    if (SURFACES.has(finding.surface)&&(UNKNOWN_RULES.has(finding.rule)||finding.severity==='unavailable')) blocked.add(finding.surface);
  }
  // Findings are opaque evidence; never pass source excerpts, links, rule strings
  // outside the fixed vocabulary or model suggestions into an action.
  for (const f of report.findings) {
    const evidenceSurfaces=f.surface==='live:feed:cross-sort'&&f.rule==='cross_sort_material_conflict'
      ? ['live:feed:score','live:feed:new'] : SURFACES.has(f.surface)?[f.surface]:[];
    if (!evidenceSurfaces.length || !(REPAIR_CANDIDATES.has(f.rule)||REVIEW_CANDIDATES.has(f.rule))) continue;
    const entity = hash(f.key);
    const group = hash(JSON.stringify([POLICY, f.rule, entity]));
    const nextStatus = !revision || f.severity==='unavailable' || evidenceSurfaces.some(surface=>!observed.has(surface)||blocked.has(surface))
      ? 'blocked_unknown_or_stale' : REPAIR_CANDIDATES.has(f.rule) && KEY.test(f.key)
      ? 'blocked_missing_evidence' : 'requires_source_review';
    const existing = incidents.get(group);
    const row = existing ?? {incident_id:group,rule:f.rule,entity_digest:entity,status:nextStatus,surfaces:[],fingerprints:[]};
    // Strongest blocker wins across surfaces. A missing/bounded surface cannot
    // imply recovery or substitute for proof on another surface.
    if (row.status !== nextStatus) row.status = row.status === 'blocked_unknown_or_stale' || nextStatus === 'blocked_unknown_or_stale' ? 'blocked_unknown_or_stale' : 'requires_source_review';
    if (!row.surfaces.includes(f.surface)) row.surfaces.push(f.surface);
    if (!row.fingerprints.includes(f.fingerprint)) row.fingerprints.push(f.fingerprint);
    incidents.set(group,row);
  }
  base.incidents = [...incidents.values()].map(x=>({...x,surfaces:x.surfaces.sort(),fingerprints:x.fingerprints.sort()})).sort((a,b)=>a.incident_id.localeCompare(b.incident_id));
  base.status = base.incidents.length ? 'blocked' : !revision || blocked.size || observed.size !== SURFACES.size ? 'coverage_unavailable' : 'no_candidates';
  return base;
}
