import expressions from "../../frontend/src/features/dashboard/data/academic-expressions.json";
import questions from "../../frontend/src/features/dashboard/data/daily-questions.json";
import {
  academicExpressionSchema,
  createDiscoverySchedule,
  dailyPublicationSchema,
  dailyQuestionSchema,
} from "../../packages/shared/src/index";

const select = createDiscoverySchedule(
  dailyQuestionSchema.array().length(30).parse(questions),
  academicExpressionSchema.array().length(30).parse(expressions),
);
const firstZoneInstant = Date.now() + 14 * 3_600_000;
const days = Array.from({ length: 10 }, (_, index) => {
  const day = new Date(firstZoneInstant + (index - 2) * 86_400_000).toISOString().slice(0, 10);
  const { question, expression } = select(day);
  return dailyPublicationSchema.parse({
    id: `discovery-${day}-v1`,
    day,
    version: 1,
    question: { ...question, id: `yds-${day}-v1` },
    expression: { ...expression, id: `academic-${day}-v1` },
  });
});

function escapeLiteral(value: string) {
  return `'${value.replaceAll("'", "''")}'`;
}

// Feed stdout to psql -X -v ON_ERROR_STOP=1 using the dedicated curator role.
// Treat the reports as committed only when that psql process succeeds.
console.log(
  "begin;\nset local role atlas_discovery_curator;\nset local standard_conforming_strings = on;\nset local lock_timeout = '5s';\nset local statement_timeout = '15s';",
);
for (const publication of days) {
  const day = escapeLiteral(publication.day);
  const payload = escapeLiteral(JSON.stringify(publication));
  console.log(
    `select ${day} as day, atlas_discovery_private.curate_pool_day(${day}::date,${payload}::jsonb) as status;`,
  );
}
console.log("commit;");
