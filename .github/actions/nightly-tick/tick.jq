# This program tells if a tick of a nightly workflow starts the night run. Its input is an object: now and after (the
# UTC time "HH:MM" of the night run), self (the id of this run), job (the name of the job that the night run starts) and
# runs (the schedule runs of the workflow, each with its id, its created_at and the name, status and conclusion of each
# job). The output is "true" or "false", a tab and the reason.
#
# A job "ran" when it is not complete, or when it completed with a result. A skip or a cancel decides nothing, thus the
# next tick starts the night run again. A failure is a result: the next tick does not start the night run again.
def ran: .status != "completed" or ([.conclusion] | inside(["success", "failure", "timed_out", "neutral"]));
def named($job): .name == $job or (.name | startswith($job + " "));

(.now[0:10] + "T" + .after + ":00Z") as $start
| ($start | fromdateiso8601) as $from
| .self as $self
| .job as $job
| if (.now | fromdateiso8601) < $from then
    "false\tThe time \(.now) is before \($start), the time of the night run."
  else
    [.runs[] | select(.id != $self and (.created_at | fromdateiso8601) >= $from)
      | select(any(.jobs[]; named($job) and ran)) | .id] as $ran
    | if ($ran | length) > 0 then
        "false\tThe run \($ran[0]) of this day ran the job \($job)."
      else
        "true\tNo schedule run since \($start) ran the job \($job)."
      end
  end
