// QuizMap AI demo server. Run: node server.js  (no npm install needed)
const http = require('http');
const config = require('./src/config');
const db = require('./src/db');
const { dispatch } = require('./src/http');
require('./src/routes');
const { seed } = require('./src/seed');

async function main() {
  if (!(await db.load())) {
    console.log('No data found, seeding demo data...');
    await seed();
  }
  const server = http.createServer(dispatch);
  server.listen(config.port, () => {
    const store = db.useSupabase() ? `Supabase (${config.supabase.url})` : `JSON (${config.dbFile})`;
    console.log(`\nQuizMap AI backend running at http://localhost:${config.port}`);
    console.log(`Database: ${store}`);
    console.log('Logins (password in brackets): admin [admin123]  teacher1 [teacher123]  student1 [student123]\n');
  });
}
main();
