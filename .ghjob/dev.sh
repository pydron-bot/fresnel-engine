npx tsc --noEmit && npx tsc -p tsconfig.examples.json && echo TYPES OK
npm run dev -- --port 5177 --strictPort > dev.log 2>&1 &
sleep 12
curl -s -o a.html -w '%{http_code} %{content_type} %{size_download}\n' http://localhost:5177/docs/
curl -s -w '\n%{http_code} %{content_type}\n' http://localhost:5177/docs/rigid-bodies.html | tail -c 300
curl -s -o /dev/null -w '%{http_code} %{content_type} %{size_download}\n' http://localhost:5177/docs/search.json
curl -s -o /dev/null -w '%{http_code} %{content_type} %{size_download}\n' http://localhost:5177/docs/img/examples-docs-pictures-tether.jpg
curl -s -o /dev/null -w '%{http_code} %{content_type} %{size_download}\n' http://localhost:5177/docs/main.ts
curl -s -o /dev/null -w '%{http_code} %{content_type} %{size_download}\n' http://localhost:5177/docs/docs.css
grep -c 'main.ts' a.html
npm run build:site && ls dist-demo dist-demo/docs | head -40 && npm run build && npm pack --dry-run --ignore-scripts 2>&1 | grep -i 'diagrams\|docs/site\|total files'
kill %1
