import { loadLocalEnv } from './env';
import { runPostgresSchema } from '../src/lib/postgresSchema';

loadLocalEnv();

async function main() {
  await runPostgresSchema();
  console.log('PostgreSQL schema is initialized.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
