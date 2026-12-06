import type { GameSession, OnlineCommand, OnlineStart } from "@yds-atlas/shared";
import type { SQL } from "bun";
import { type MatchingTiming, measureAssessment } from "../../shared/matching-timing";

export async function completeStudyProgress(
  db: SQL,
  owner: string,
  id: string,
  cmd: OnlineCommand,
  outcome: { state: GameSession; revision: number },
  timing?: MatchingTiming,
) {
  const completed = { ...outcome.state, id, assessmentActions: [] };
  // UPDATE takes the row lock and rechecks the revision. A losing writer scores nothing.
  // The existing volatile scorer sees the completed row. A failure rolls the statement back.
  const started = performance.now();
  const [row] = await db`with won as (
      update atlas_account.online_assessments
        set state=${outcome.state}::jsonb,status='complete',revision=${outcome.revision},
          last_command=${cmd.command}::uuid,last_request=${cmd}::jsonb
        where user_id=${owner}::uuid and id=${id}::uuid and status='active'
          and revision=${cmd.revision} and last_command is distinct from ${cmd.command}::uuid
          and expires_at>clock_timestamp()
        returning id,user_id,word_versions
      )
      select public.atlas_finish_learning_session(
        user_id,id,public.atlas_store_learning_session(
          user_id,id,${completed}::jsonb || jsonb_build_object(
            'assessmentVersions',coalesce(word_versions,'{}'::jsonb)
          ),0,true
        )
      ) as result from won`;
  timing?.record(row ? "result_store_and_score" : "completion_conflict_check", started);
  return row?.result;
}

export async function insertActiveAssessment(
  tx: Pick<SQL, "unsafe">,
  owner: string,
  start: OnlineStart,
  state: GameSession,
  versions: Record<string, string>,
  timing?: MatchingTiming,
) {
  const [row] = await measureAssessment(timing, "assessment_write", () =>
    tx.unsafe(
      "insert into atlas_account.online_assessments " +
        "(id,user_id,state,start_command,start_request,status,expires_at,word_versions) " +
        "select gen_random_uuid(),$1::uuid,$2::jsonb,$3::uuid,$4::jsonb,'active',now()+interval '24 hours',$5::jsonb " +
        "where not exists (select from atlas_account.online_assessments " +
        "where user_id=$1::uuid and (start_command=$3::uuid or status='active')) " +
        "returning id,revision,state,status",
      [owner, state, start.command, start, versions],
    ),
  );
  return row;
}
