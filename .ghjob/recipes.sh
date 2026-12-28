set -e
npm run -s build || npm run -s build:lib
node scripts/learning/recipes.mjs "" ropes
