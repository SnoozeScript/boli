// SPDX-License-Identifier: AGPL-3.0-or-later
import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { missedCall } from "../retries";
import type { Database } from "./db";
import {
  calls,
  dispatchInvitations as invites,
  dispatchJobs as jobs,
  dispatchSuppressions as stops,
} from "./schema";

export const series = sql<string | null>`coalesce(${invites.seriesId},${invites.runId})`;

// A bulk retry is dispatched individually. Keep the original campaign for
// reporting while authenticating its callback against the new direct job.
export const reportingCampaign = sql<string | null>`coalesce(${calls.campaignId},(
 select root.job_id from ${invites} as child
 join ${invites} as root on root.run_id=child.series_id
 join ${jobs} as origin on origin.id=root.job_id and origin.kind='campaign'
 where child.run_id=${calls.runId}
))`;

// Include earlier attempts even when they fall outside the latest 100 calls.
// Never return run identifiers, phone hashes or encrypted destinations.
export async function withAttempts<T extends { id: string; series: string | null }>(
  db: Database,
  owner: string,
  rows: T[],
) {
  const ids = [...new Set(rows.flatMap((row) => (row.series ? [row.series] : [])))];
  const history = ids.length
    ? await db
        .select({
          series,
          id: calls.id,
          status: calls.status,
          quality: calls.quality,
          userSpeech: calls.userSpeech,
          participation: calls.participation,
          attempt: calls.attemptId,
          finished: calls.finishedAt,
          created: calls.createdAt,
          sent: jobs.sentAt,
          kind: jobs.kind,
          state: jobs.state,
          retryAt: invites.retryAt,
          stopped: stops.ownerId,
        })
        .from(calls)
        .innerJoin(invites, eq(invites.runId, calls.runId))
        .innerJoin(jobs, eq(jobs.id, invites.jobId))
        .leftJoin(
          stops,
          and(eq(stops.ownerId, jobs.ownerId), eq(stops.phoneHash, invites.phoneHash)),
        )
        .where(
          and(
            eq(jobs.ownerId, owner),
            or(inArray(invites.seriesId, ids), inArray(invites.runId, ids)),
          ),
        )
        .orderBy(asc(calls.createdAt))
    : [];
  const groups = new Map<string, typeof history>();
  for (const entry of history) {
    if (!entry.series) continue;
    const group = groups.get(entry.series) ?? [];
    group.push(entry);
    groups.set(entry.series, group);
  }
  return rows.map(({ series, ...row }) => {
    const group = series && groups.get(series);
    if (!group) return row;
    const last = group.at(-1);
    const attempts = group
      .filter((a) => a.attempt || (a.sent && !["blocked", "rejected"].includes(a.state)))
      .map((a) => ({
        id: a.id,
        status: a.status,
        at: a.kind === "direct" ? (a.sent ?? a.created) : a.created,
      }));
    return {
      ...row,
      attempts,
      retryAt: last?.retryAt,
      queued: last?.kind === "direct" && (last.state === "queued" || last.state === "leased"),
      canRetry: !!(
        last &&
        last.id === row.id &&
        last.finished &&
        last.attempt &&
        !last.stopped &&
        missedCall(last) &&
        !["blocked", "rejected", "uncertain"].includes(last.state)
      ),
    };
  });
}
