set -o pipefail
npm run -s test:curbside:travel -- --size=320x180 --own --save --midnight --laps=2 --route=lowkey,city,lowkey 2>&1 | grep -vE "ms at most|shaders:|^ +[a-zA-Z(|]" | tail -30
