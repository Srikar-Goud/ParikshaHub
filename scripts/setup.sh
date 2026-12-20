set -eu
(cd /source && tar --exclude=node_modules -cf - apps services simulators packages workers scripts prisma tests main.ts package*.json tsconfig.json eslint.config.js) | tar -xf -
npm ci --no-audit
npm run build
for owner in applications gateway examinations evaluation publication; do
 DATABASE_URL="postgresql://$owner@postgres/$owner" npx prisma migrate deploy
done
node dist/scripts/demo.js
